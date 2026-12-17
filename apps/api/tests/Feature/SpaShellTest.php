<?php

namespace Tests\Feature;

use Tests\TestCase;

class SpaShellTest extends TestCase
{
    public function test_any_path_serves_the_built_frontend(): void
    {
        $index = tempnam(sys_get_temp_dir(), 'spa');
        file_put_contents($index, '<!doctype html><div id="root"></div>');
        config(['takto.spa_index' => $index]);

        $this->get('/')->assertOk();
        $this->get('/projekte/123/terminplan')->assertOk();

        unlink($index);
    }

    public function test_missing_build_is_reported_instead_of_a_blank_page(): void
    {
        config(['takto.spa_index' => '/nonexistent/index.html']);

        $this->get('/')->assertStatus(503)->assertSee('Frontend not built');
    }

    public function test_health_endpoint_is_up(): void
    {
        $this->get('/up')->assertOk();
    }
}
