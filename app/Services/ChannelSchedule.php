<?php

namespace App\Services;

use App\Models\Evento;
use App\Models\InstitutionalAd;
use App\Models\ScheduledVideo;
use App\Models\Transmision;
use Carbon\Carbon;
use Illuminate\Support\Facades\Storage;

class ChannelSchedule
{
    public function timeline(): array
    {
        $intervals = app(ChannelClock::class)->intervals();
        $cursor = 0;
        $items = [];
        $now = now()->timestamp;
        // Los videos solo para el catálogo no forman parte de la señal.
        $events = Evento::withTrashed()->whereHas('scheduledVideo', fn ($q) => $q->where('on_channel', true))->with('scheduledVideo')
            ->orderBy('fecha_inicio')->orderBy('id')->get();
        foreach ($events as $event) {
            if ($event->scheduledVideo->processing_status !== 'ready') continue;
            // Sin autorización de difusión vigente no sale al aire.
            if (! $event->trashed() && $event->estado !== 'cancelado' && ! $event->hasValidAuthorization()) continue;
            $unavailable = $event->trashed() || $event->estado === 'cancelado';
            // Historical slots retain their place: deleting archives must not rewind today's channel.
            $start = max($cursor, $event->fecha_inicio->timestamp, $event->scheduledVideo->ready_at?->timestamp ?? 0);
            $withdrawnAt = $event->deleted_at ?? $event->updated_at;
            if ($unavailable && $withdrawnAt->timestamp <= $start) {
                continue;
            }
            $duration = $event->scheduledVideo->duration;
            $end = $start + $duration;
            $paused = 0;
            $isPaused = false;
            foreach ($intervals as [$a, $b]) {
                if ($b <= $start) {
                    continue;
                }
                if ($a >= $end) {
                    break;
                }
                $overlapStart = max($a, $start);
                $end += $b - $overlapStart;
                $paused += max(0, min($now, $b) - $overlapStart);
                if ($a <= $now && $now < $b) {
                    $isPaused = true;
                }
            }
            $position = max(0, min($duration, $now - $start - $paused));
            $state = $unavailable ? 'cancelled' : ($now < $start ? 'upcoming' : ($now >= $end ? 'ended' : ($isPaused ? 'paused' : 'playing')));
            $items[$event->id] = ['event' => $event, 'state' => $state, 'position' => $position,
                'duration' => $duration, 'starts_at' => Carbon::createFromTimestamp($start)->toIso8601String(),
                'ends_at' => Carbon::createFromTimestamp($end)->toIso8601String(), 'server_time' => now()->toIso8601String()];
            $cursor = $end;
        }

        return $items;
    }

    public function playback(ScheduledVideo $video): array
    {
        if ($video->processing_status !== 'ready') return ['state' => $video->processing_status === 'failed' ? 'failed' : 'processing', 'position' => 0, 'duration' => $video->duration, 'server_time' => now()->toIso8601String()];
        // Video del catálogo: disponible a demanda en cuanto está listo.
        if ($video->isCatalogOnly()) return ['state' => 'ended', 'position' => 0, 'duration' => $video->duration, 'server_time' => now()->toIso8601String()];
        $fallback = 'cancelled';
        // Fuera de la señal por no tener autorización de difusión vigente: no está cancelado.
        $event = $video->evento;
        if ($event && ! $event->trashed() && $event->estado !== 'cancelado' && ! $event->hasValidAuthorization()) $fallback = 'unauthorized';
        $item = $this->timeline()[$video->evento_id] ?? ['state' => $fallback, 'position' => 0, 'duration' => $video->duration, 'server_time' => now()->toIso8601String()];
        unset($item['event']);

        return $item;
    }

    public function live(): ?Transmision
    {
        return Transmision::with('evento')->where('activo', true)->whereNull('finalizado_en')
            ->where('last_signal_at', '>', now()->subSeconds(ChannelClock::SIGNAL_TTL))
            // The 24/7 channel is public: internal or restricted events never air on it.
            ->whereHas('evento', fn ($q) => $q->where('estado', 'en_vivo')->where('visibilidad', 'publico')->authorized()->whereDoesntHave('scheduledVideo'))
            ->orderBy('iniciado_en')->orderBy('id')->first();
    }

    public function advertisement(): ?array
    {
        $ads = InstitutionalAd::where('is_active', true)->where('processing_status', 'ready')
            ->whereNotNull('path')->where('duration', '>', 0)->orderBy('id')->get()
            ->filter(fn ($ad) => Storage::disk('local')->exists($ad->path));
        $total = $ads->sum('duration');
        if ($total <= 0) return null;

        // A shared clock keeps every viewer on the same advertisement and
        // automatically loops the available institutional material in gaps.
        $anchor = $ads->first()->ready_at?->timestamp ?? $ads->first()->created_at?->timestamp ?? 0;
        $offset = max(0, now()->timestamp - $anchor) % $total;
        foreach ($ads as $ad) {
            if ($offset < $ad->duration) {
                return ['ad' => $ad, 'position' => $offset, 'duration' => $ad->duration, 'state' => 'playing'];
            }
            $offset -= $ad->duration;
        }

        return null;
    }

    public function summary(?array $items = null, bool $includeCoverage = false): array
    {
        $items ??= $this->timeline();
        $available = array_filter($items, fn ($i) => $i['state'] !== 'cancelled');
        $endsAt = collect($available)->max('ends_at');
        $summary = ['count' => count($available), 'totalSeconds' => array_sum(array_column($available, 'duration')),
            'remainingSeconds' => array_sum(array_map(fn ($i) => $i['duration'] - $i['position'], $available)),
            'endsAt' => $endsAt];
        if (! $includeCoverage) return $summary;

        $cursor = now()->timestamp;
        $horizon = $cursor + 24 * 3600;
        $firstGap = null;
        foreach ($available as $item) {
            $start = Carbon::parse($item['starts_at'])->timestamp;
            $end = Carbon::parse($item['ends_at'])->timestamp;
            if ($end <= $cursor) continue;
            if ($start > $cursor) {
                $firstGap = $cursor;
                break;
            }
            $cursor = max($cursor, $end);
            if ($cursor >= $horizon) break;
        }
        if ($firstGap === null && $cursor < $horizon) $firstGap = $cursor;
        $hasAdFallback = $firstGap !== null && $this->advertisement() !== null;

        return $summary + [
            'firstGapAt' => $firstGap === null ? null : Carbon::createFromTimestamp($firstGap)->toIso8601String(),
            'hasAdFallback' => $hasAdFallback];
    }
}
