<?php

namespace App\Support;

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * Microsoft Entra ID sign-in with the OpenID Connect authorization code flow.
 *
 * The ID token is received directly from Microsoft's token endpoint over TLS in exchange
 * for the code and our client secret, so its claims are trusted without checking the
 * signature (OpenID Connect Core 3.1.3.7). Audience, issuer, nonce and expiry are checked.
 */
class MicrosoftOidc
{
    public function isConfigured(): bool
    {
        return filled(config('services.microsoft.client_id')) && filled(config('services.microsoft.client_secret'));
    }

    public function redirectUri(): string
    {
        return url('/auth/microsoft/callback');
    }

    public function authorizeUrl(string $state, string $nonce): string
    {
        return $this->base().'/authorize?'.http_build_query([
            'client_id' => config('services.microsoft.client_id'),
            'response_type' => 'code',
            'redirect_uri' => $this->redirectUri(),
            'response_mode' => 'query',
            'scope' => 'openid profile email',
            'state' => $state,
            'nonce' => $nonce,
            'prompt' => 'select_account',
        ]);
    }

    public function identityFromCode(string $code, string $expectedNonce): MicrosoftIdentity
    {
        $response = Http::asForm()->timeout(15)->post($this->base().'/token', [
            'client_id' => config('services.microsoft.client_id'),
            'client_secret' => config('services.microsoft.client_secret'),
            'grant_type' => 'authorization_code',
            'code' => $code,
            'redirect_uri' => $this->redirectUri(),
        ]);

        if ($response->failed() || ! is_string($response->json('id_token'))) {
            throw new RuntimeException('Microsoft token request failed.');
        }

        $parts = explode('.', $response->json('id_token'));
        $claims = count($parts) === 3 ? json_decode((string) base64_decode(strtr($parts[1], '-_', '+/')), true) : null;
        if (! is_array($claims)) {
            throw new RuntimeException('Microsoft ID token is malformed.');
        }

        $tenantId = (string) ($claims['tid'] ?? '');
        $objectId = (string) ($claims['oid'] ?? '');
        $valid = ($claims['aud'] ?? null) === config('services.microsoft.client_id')
            && Str::isUuid($tenantId)
            && Str::isUuid($objectId)
            && ($claims['iss'] ?? null) === "https://login.microsoftonline.com/{$tenantId}/v2.0"
            && is_string($claims['nonce'] ?? null) && hash_equals($expectedNonce, $claims['nonce'])
            && (int) ($claims['exp'] ?? 0) > time();

        if (! $valid) {
            throw new RuntimeException('Microsoft ID token failed validation.');
        }

        $email = $claims['email'] ?? $claims['preferred_username'] ?? null;

        return new MicrosoftIdentity(
            tenantId: $tenantId,
            objectId: $objectId,
            name: (string) ($claims['name'] ?? $email ?? 'Microsoft-Konto'),
            email: is_string($email) && filter_var($email, FILTER_VALIDATE_EMAIL) ? Str::lower($email) : null,
        );
    }

    private function base(): string
    {
        return 'https://login.microsoftonline.com/'.config('services.microsoft.tenant').'/oauth2/v2.0';
    }
}
