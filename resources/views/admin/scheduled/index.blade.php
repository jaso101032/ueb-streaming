<x-app-layout>
    @php
        $scheduledProps = [
            'uploadLimits' => \App\Support\UploadLimits::scheduled(),
            'summary' => $summary, 'channelUrl' => route('channel.index'),
            'action' => route('admin.scheduled.store'), 'csrf' => csrf_token(),
            'progressUrl' => route('admin.scheduled.progress', ['page' => $events->currentPage()]),
            'adAction' => route('admin.ads.store'),
            'ads' => $ads->map(fn ($ad) => [
                'id' => $ad->id, 'title' => $ad->title, 'duration' => $ad->duration,
                'status' => $ad->processing_status, 'active' => $ad->is_active,
                'progress' => $ad->processing_progress,
                'error' => $ad->processing_error,
                'toggleUrl' => route('admin.ads.toggle', $ad),
                'retryUrl' => route('admin.ads.retry', $ad),
                'deleteUrl' => route('admin.ads.destroy', $ad),
            ])->values(),
            'timezone' => config('app.timezone'), 'categories' => $categories->map->only(['id', 'nombre'])->values(),
            'faculties' => \App\Models\Facultad::orderBy('nombre')->get(['id', 'nombre']),
            'careers' => \App\Models\Carrera::orderBy('nombre')->get(['id', 'nombre', 'facultad_id']),
            'old' => session()->getOldInput(), 'errors' => $errors->all(), 'success' => session('success'),
            'events' => $events->map(fn ($event) => [
                'id' => $event->id, 'title' => $event->titulo,
                'day' => $event->fecha_inicio->format('d'), 'month' => $event->fecha_inicio->format('m / Y'),
                'time' => $event->fecha_inicio->format('H:i'), 'minutes' => ceil($event->scheduledVideo->duration / 60),
                'estimatedStart' => $timeline[$event->id]['starts_at'] ?? null,
                'state' => $event->scheduledVideo->processing_status !== 'ready' ? $event->scheduledVideo->processing_status : ($timeline[$event->id]['state'] ?? ($event->estado !== 'cancelado' && ! $event->hasValidAuthorization() ? 'unauthorized' : 'cancelled')),
                'progress' => $event->scheduledVideo->processing_progress,
                'error' => $event->scheduledVideo->processing_error,
                'retryUrl' => route('admin.scheduled.retry', $event),
                'sourceBytes' => $event->scheduledVideo->source_bytes, 'optimizedBytes' => $event->scheduledVideo->optimized_bytes, 'url' => route('eventos.show', $event),
                'image' => $event->miniatura ? asset('storage/'.$event->miniatura) : null, 'category' => $event->categoria?->nombre,
                'adminUrl' => route('admin.eventos.show', $event), 'deleteUrl' => route('admin.eventos.destroy', $event),
            ])->values(),
            // Agenda del canal: lo que está al aire y lo que viene, en orden.
            'agenda' => collect($timeline)->filter(fn ($i) => in_array($i['state'], ['playing', 'paused', 'upcoming'], true))
                ->sortBy('starts_at')->values()->map(fn ($i) => [
                    'id' => $i['event']->id, 'title' => $i['event']->titulo, 'state' => $i['state'],
                    'startsAt' => $i['starts_at'], 'endsAt' => $i['ends_at'], 'duration' => $i['duration'],
                    'category' => $i['event']->categoria?->nombre,
                    'image' => $i['event']->miniatura ? asset('storage/'.$i['event']->miniatura) : null,
                    'url' => route('eventos.show', $i['event']), 'adminUrl' => route('admin.eventos.show', $i['event']),
                    'deleteUrl' => route('admin.eventos.destroy', $i['event']),
                ]),
            'now' => now()->toIso8601String(),
            'adsReady' => $ads->where('is_active', true)->where('processing_status', 'ready')->count(),
            'pagination' => ['total' => $events->total(), 'current' => $events->currentPage(), 'last' => $events->lastPage(),
                'previous' => $events->previousPageUrl(), 'next' => $events->nextPageUrl()],
        ];
    @endphp
    <div id="uebtv-scheduled-studio" data-props="{{ json_encode($scheduledProps) }}"></div>
    <noscript><p class="studio-page">Activa JavaScript para gestionar el contenido programado.</p></noscript>
</x-app-layout>
