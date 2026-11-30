<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Las páginas de error se muestran en español, con la marca de UEBTV y sin textos técnicos. */
class ErrorPagesTest extends TestCase
{
    use RefreshDatabase;

    public function test_not_found_page_is_in_spanish_with_mascot(): void
    {
        $this->get('/eventos/999999')->assertNotFound()
            ->assertSee('Video o página no disponible')
            ->assertSee('mascota-ueb.webp')
            ->assertSee('Ir al catálogo')
            ->assertDontSee('Not Found');
    }

    public function test_unprocessable_page_shows_our_message_but_not_default_english_text(): void
    {
        \Illuminate\Support\Facades\Route::get('/_prueba-422', fn () => abort(422, 'La clave no puede cambiar después de comenzar la grabación.'));
        \Illuminate\Support\Facades\Route::get('/_prueba-422-sin-mensaje', fn () => abort(422));

        $this->get('/_prueba-422')->assertStatus(422)->assertSee('No se pudo completar la acción')
            ->assertSee('La clave no puede cambiar después de comenzar la grabación.');
        $this->get('/_prueba-422-sin-mensaje')->assertStatus(422)->assertSee('No se pudo completar la acción')
            ->assertDontSee('Unprocessable');
    }

    public function test_json_requests_keep_json_errors(): void
    {
        $this->getJson('/eventos/999999')->assertNotFound()->assertJsonStructure(['message']);
    }
}
