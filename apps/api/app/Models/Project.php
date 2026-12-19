<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

#[Fillable(['organization_id', 'name', 'number', 'start_date', 'holiday_region', 'working_weekdays'])]
class Project extends Model
{
    use HasUuids, SoftDeletes;

    /** @return HasMany<Schedule, $this> */
    public function schedules(): HasMany
    {
        return $this->hasMany(Schedule::class)->orderBy('created_at')->orderBy('id');
    }

    /** @return HasMany<ProjectClosure, $this> */
    public function closures(): HasMany
    {
        return $this->hasMany(ProjectClosure::class)->orderBy('start_date')->orderBy('id');
    }

    /** @return list<int> ISO weekdays that are worked, 1 = Monday … 7 = Sunday */
    public function workingWeekdays(): array
    {
        return array_map('intval', str_split($this->working_weekdays ?? '12345'));
    }

    /**
     * The project's work calendar in the shape the scheduling engine takes.
     *
     * @return array{workingWeekdays: list<int>, nonWorkingDates: list<string>, holidayRegion: ?string, extraWorkingDates: list<string>}
     */
    public function calendar(): array
    {
        $dates = ['pause' => [], 'work' => []];
        foreach ($this->closures as $closure) {
            // An info period is only a note: work goes on.
            $kind = $closure->kind ?? 'pause';
            if (! isset($dates[$kind])) {
                continue;
            }
            $last = strtotime($closure->end_date.' UTC');
            for ($day = strtotime($closure->start_date.' UTC'); $day <= $last; $day += 86400) {
                $dates[$kind][gmdate('Y-m-d', $day)] = true;
            }
        }

        return [
            'workingWeekdays' => $this->workingWeekdays(),
            'nonWorkingDates' => array_keys($dates['pause']),
            'holidayRegion' => $this->holiday_region,
            'extraWorkingDates' => array_keys($dates['work']),
        ];
    }

    /** @return array<string, mixed> */
    public function calendarToApi(): array
    {
        return [
            'holiday_region' => $this->holiday_region,
            'working_weekdays' => $this->workingWeekdays(),
            'closures' => $this->closures->map(fn (ProjectClosure $closure) => $closure->toApi())->values(),
        ];
    }
}
