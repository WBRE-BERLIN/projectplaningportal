<?php

namespace App\Models;

use App\Enums\Role;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Fillable(['organization_id', 'email', 'role', 'is_external', 'token_hash', 'invited_by', 'expires_at', 'accepted_at', 'revoked_at', 'placement'])]
#[Hidden(['token_hash'])]
class Invitation extends Model
{
    use HasUuids;

    public const VALID_DAYS = 14;

    /** @return BelongsTo<Organization, $this> */
    public function organization(): BelongsTo
    {
        return $this->belongsTo(Organization::class);
    }

    public static function hashToken(string $token): string
    {
        return hash('sha256', $token);
    }

    /** The invitation a link token points to, if it can still be accepted. */
    public static function findOpenByToken(string $token): ?self
    {
        return self::query()->open()->where('token_hash', self::hashToken($token))->first();
    }

    /** @param Builder<self> $query */
    public function scopeOpen(Builder $query): void
    {
        $query->whereNull('accepted_at')->whereNull('revoked_at')->where('expires_at', '>', now());
    }

    /** @return array<string, string> */
    protected function casts(): array
    {
        return [
            'role' => Role::class,
            'placement' => 'array',
            'is_external' => 'boolean',
            'expires_at' => 'datetime',
            'accepted_at' => 'datetime',
            'revoked_at' => 'datetime',
        ];
    }
}
