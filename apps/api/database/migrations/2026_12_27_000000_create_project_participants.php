<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

return new class extends Migration
{
    public function up(): void
    {
        // Firms the organization works with (subcontractors, planners). A team in a project can stand for one.
        Schema::create('companies', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->string('name', 255);
            $table->timestamps();
            $table->softDeletes();
            $table->index(['organization_id', 'deleted_at']);
        });

        // Guests who steer a project ("Management"): they see all of it. `rights` holds single rights that differ from the level.
        Schema::create('project_participants', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('project_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('membership_id')->constrained()->cascadeOnDelete();
            $table->string('level', 20);
            $table->json('rights')->nullable();
            $table->timestamps();
            $table->unique(['project_id', 'membership_id']);
        });

        // A team works in its trades: its guests act on the team's own tasks only.
        Schema::create('project_teams', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('project_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('company_id')->nullable()->constrained()->nullOnDelete();
            $table->string('name', 255);
            $table->string('level', 20);
            // False: the team's guests get nothing of the plan but their own tasks.
            $table->boolean('whole_plan')->default(true);
            $table->json('rights')->nullable();
            $table->timestamps();
            $table->index('project_id');
        });

        Schema::create('project_team_trades', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('project_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('team_id')->constrained('project_teams')->cascadeOnDelete();
            $table->foreignUuid('trade_id')->constrained()->cascadeOnDelete();
            // In one project a trade belongs to one team.
            $table->unique(['project_id', 'trade_id']);
        });

        Schema::create('project_team_members', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignUuid('organization_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('project_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('team_id')->constrained('project_teams')->cascadeOnDelete();
            $table->foreignUuid('membership_id')->constrained()->cascadeOnDelete();
            // In one project a person is in one team.
            $table->unique(['project_id', 'membership_id']);
        });

        Schema::table('tasks', function (Blueprint $table) {
            // A task given to a team by hand. Null: the team of the task's trade.
            $table->foreignUuid('team_id')->nullable()->constrained('project_teams')->nullOnDelete();
        });

        Schema::table('invitations', function (Blueprint $table) {
            // Where a guest is placed on accepting: {project_id, team_id} or {project_id, level}.
            $table->json('placement')->nullable();
        });

        Schema::table('projects', function (Blueprint $table) {
            // The picture on the project's tile, on the private disk.
            $table->string('image_path', 255)->nullable();
        });

        // What external members were given until now becomes a place in the project.
        $shares = DB::table('project_access')->join('memberships', 'memberships.id', '=', 'project_access.membership_id')
            ->where('memberships.is_external', true)
            ->get(['project_access.organization_id', 'project_access.project_id', 'project_access.membership_id', 'project_access.trade_id', 'memberships.role']);
        $teams = [];
        foreach ($shares as $share) {
            if ($share->role !== 'trade') {
                DB::table('project_participants')->insert([
                    'id' => (string) Str::uuid7(), 'organization_id' => $share->organization_id, 'project_id' => $share->project_id,
                    'membership_id' => $share->membership_id, 'level' => $share->role === 'viewer' ? 'viewer' : 'editor',
                    'created_at' => now(), 'updated_at' => now(),
                ]);

                continue;
            }
            // A share without a trade reported on every task: a reporter of the whole project.
            if ($share->trade_id === null) {
                DB::table('project_participants')->insert([
                    'id' => (string) Str::uuid7(), 'organization_id' => $share->organization_id, 'project_id' => $share->project_id,
                    'membership_id' => $share->membership_id, 'level' => 'reporter', 'created_at' => now(), 'updated_at' => now(),
                ]);

                continue;
            }
            $key = $share->project_id.'|'.$share->trade_id;
            if (! isset($teams[$key])) {
                $teams[$key] = (string) Str::uuid7();
                DB::table('project_teams')->insert([
                    'id' => $teams[$key], 'organization_id' => $share->organization_id, 'project_id' => $share->project_id,
                    'name' => DB::table('trades')->where('id', $share->trade_id)->value('name') ?? 'Team', 'level' => 'basic', 'whole_plan' => true,
                    'created_at' => now(), 'updated_at' => now(),
                ]);
                DB::table('project_team_trades')->insert([
                    'id' => (string) Str::uuid7(), 'organization_id' => $share->organization_id, 'project_id' => $share->project_id,
                    'team_id' => $teams[$key], 'trade_id' => $share->trade_id,
                ]);
            }
            DB::table('project_team_members')->insert([
                'id' => (string) Str::uuid7(), 'organization_id' => $share->organization_id, 'project_id' => $share->project_id,
                'team_id' => $teams[$key], 'membership_id' => $share->membership_id,
            ]);
        }
    }

    public function down(): void
    {
        Schema::table('projects', fn (Blueprint $table) => $table->dropColumn('image_path'));
        Schema::table('invitations', fn (Blueprint $table) => $table->dropColumn('placement'));
        Schema::table('tasks', function (Blueprint $table) {
            $table->dropConstrainedForeignId('team_id');
        });
        Schema::dropIfExists('project_team_members');
        Schema::dropIfExists('project_team_trades');
        Schema::dropIfExists('project_teams');
        Schema::dropIfExists('project_participants');
        Schema::dropIfExists('companies');
    }
};
