@php
    // Página de error propia (en español y con la mascota) para que nunca se vea
    // la página genérica en inglés. Es autónoma: no depende de Vite ni de la base
    // de datos, así también se muestra cuando falla el resto de la aplicación.
    $code = $code ?? 500;
    $detail = null;
    if (isset($exception) && in_array($code, [403, 422], true)) {
        $message = trim((string) $exception->getMessage());
        // Solo mostramos mensajes propios de UEBTV, nunca los textos técnicos por defecto.
        if ($message !== '' && ! preg_match('/^(Forbidden|This action is unauthorized\.?|Unprocessable (Content|Entity))$/i', $message)) {
            $detail = $message;
        }
    }
    $home = url('/');
    $catalog = \Illuminate\Support\Facades\Route::has('eventos.index') ? route('eventos.index') : $home;
@endphp
<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    <title>{{ $title }} · UEBTV</title>
    <style>
        :root { --bg: #071630; --card: #0d2246; --line: #1f3a68; --text: #eef3fb; --muted: #a9bad6; --brand: #2878c4; --accent: #e8473c; }
        @media (prefers-color-scheme: light) { :root { --bg: #e9eff8; --card: #ffffff; --line: #d3deee; --text: #0b1d3a; --muted: #4a5d7c; } }
        * { box-sizing: border-box; }
        html, body { margin: 0; min-height: 100%; }
        body { min-height: 100vh; display: grid; place-items: center; padding: 24px 16px; background: var(--bg); color: var(--text);
            font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
        main { width: 100%; max-width: 760px; display: grid; grid-template-columns: 180px 1fr; gap: 32px; align-items: center;
            background: var(--card); border: 1px solid var(--line); border-radius: 24px; padding: 36px 40px; box-shadow: 0 24px 60px rgba(0, 0, 0, .22); }
        .mascot { width: 100%; max-width: 180px; height: auto; justify-self: center; }
        .logo { height: 34px; width: auto; display: block; margin-bottom: 18px; }
        .code { display: inline-block; font-size: 13px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; color: var(--brand); margin: 0 0 8px; }
        h1 { font-size: clamp(26px, 4vw, 34px); line-height: 1.15; margin: 0 0 12px; }
        p { color: var(--muted); font-size: 16px; line-height: 1.55; margin: 0 0 10px; }
        .detail { color: var(--text); background: rgba(40, 120, 196, .12); border-left: 3px solid var(--brand); padding: 10px 14px; border-radius: 8px; margin: 14px 0; }
        .actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 22px; }
        a.btn { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 0 20px; border-radius: 999px; font-weight: 700;
            font-size: 15px; text-decoration: none; border: 1px solid var(--line); color: var(--text); }
        a.btn.primary { background: var(--brand); border-color: var(--brand); color: #fff; }
        a.btn:focus-visible { outline: 3px solid #8cc2ff; outline-offset: 3px; }
        @media (max-width: 600px) { main { grid-template-columns: 1fr; text-align: center; padding: 28px 20px; gap: 16px; }
            .mascot { max-width: 120px; } .logo { margin: 0 auto 14px; } .actions { justify-content: center; } }
    </style>
</head>
<body>
<main>
    <img class="mascot" src="{{ asset('images/brand/mascota-ueb.webp') }}" alt="Mascota de la UEB" width="180" height="350">
    <section>
        <img class="logo" src="{{ asset('images/brand/uebtv-logo-transparent.webp') }}" alt="UEBTV">
        <span class="code">Error {{ $code }}</span>
        <h1>{{ $title }}</h1>
        <p>{{ $text }}</p>
        @if ($detail)
            <p class="detail" role="status">{{ $detail }}</p>
        @endif
        <div class="actions">
            @if (($back ?? true) && url()->previous() !== url()->current())
                <a class="btn" href="{{ url()->previous() }}">Volver</a>
            @endif
            <a class="btn primary" href="{{ $catalog }}">Ir al catálogo</a>
            <a class="btn" href="{{ $home }}">Ver la señal</a>
        </div>
    </section>
</main>
</body>
</html>
