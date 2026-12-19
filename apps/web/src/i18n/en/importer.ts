import type { importerDe } from '../importer';

/** English texts for the import of a plan from Microsoft Project. */

const count = (n: number, one: string, many: string) => (n === 1 ? one : many.replace('{n}', String(n)));

/** One sentence per warning code of the server (`MsProjectXmlImporter::WARNINGS`); `n` is how many it is about. */
export const importWarnings: Record<string, (n: number) => string> = {
  durations_rounded: (n) => count(n, '1 duration was not a whole working day and was rounded up.', '{n} durations were not whole working days and were rounded up.'),
  elapsed_durations: (n) => count(n, '1 duration was given in calendar days. Takto converted it into working days (7 calendar days = one working week).', '{n} durations were given in calendar days. Takto converted them into working days (7 calendar days = one working week).'),
  milestone_durations: (n) => count(n, '1 milestone had a duration. In Takto a milestone has none.', '{n} milestones had a duration. In Takto a milestone has none.'),
  promoted_to_group: (n) => count(n, '1 task had subtasks and is now a summary task.', '{n} tasks had subtasks and are now summary tasks.'),
  names_shortened: (n) => count(n, '1 name was longer than 255 characters and was shortened.', '{n} names were longer than 255 characters and were shortened.'),
  constraints_ignored: (n) =>
    count(n, '1 constraint (e.g. “Must Start On”) was not taken over.', '{n} constraints (e.g. “Must Start On”) were not taken over.') + ' Takto only knows “Start No Earlier Than”.',
  deadlines_ignored: (n) => count(n, '1 deadline on a task was not taken over.', '{n} deadlines on tasks were not taken over.') + ' In Takto contractual dates exist only on milestones.',
  manual_tasks: (n) => count(n, '1 manually scheduled task is now calculated automatically.', '{n} manually scheduled tasks are now calculated automatically.'),
  inactive_tasks: (n) => count(n, '1 inactive task was left out.', '{n} inactive tasks were left out.'),
  recurring_tasks: (n) => count(n, '1 task belongs to a recurring task series. Takto does not know the series itself.', '{n} tasks belong to recurring task series. Takto does not know the series themselves.'),
  external_tasks: (n) => count(n, '1 task from another project was left out.', '{n} tasks from other projects were left out.'),
  links_to_groups: (n) =>
    count(n, '1 link on a summary task was left out.', '{n} links on summary tasks were left out.') + ' Please link the tasks inside them directly.',
  links_unknown: (n) => count(n, '1 link pointed to a task that does not exist in the plan and was left out.', '{n} links pointed to tasks that do not exist in the plan and were left out.'),
  links_external: (n) => count(n, '1 link to another project was left out.', '{n} links to other projects were left out.'),
  links_duplicate: (n) => count(n, '1 duplicate link was left out.', '{n} duplicate links were left out.'),
  lag_rounded: (n) => count(n, '1 lag was not a whole working day and was rounded.', '{n} lags were not whole working days and were rounded.'),
  lag_percent: (n) => count(n, '1 lag in per cent was not taken over. The link now has no lag.', '{n} lags in per cent were not taken over. The links now have no lag.'),
  lag_elapsed: (n) => count(n, '1 lag was given in calendar days. Takto converted it into working days.', '{n} lags were given in calendar days. Takto converted them into working days.'),
  resources_ignored: (n) => count(n, '1 resource was not taken over.', '{n} resources were not taken over.') + ' Assign trades to the tasks instead.',
  assignments_ignored: (n) => count(n, '1 resource assignment was not taken over.', '{n} resource assignments were not taken over.'),
  calendar_free: (n) => count(n, '1 non-working period from the calendar of the file was taken over.', '{n} non-working periods from the calendar of the file were taken over.') + ' You find them under “More › Calendar”.',
  calendar_work: (n) => count(n, '1 extra working day from the calendar of the file was taken over.', '{n} extra working days from the calendar of the file were taken over.') + ' Work is done on these days although they would otherwise be free.',
  calendar_left_out: (n) => count(n, '1 exception in the calendar of the file was not taken over because there were too many.', '{n} exceptions in the calendar of the file were not taken over because there were too many.') + ' Please check the calendar under “More › Calendar”.',
  calendar_exceptions: (n) =>
    count(n, '1 recurring exception in the calendar was not taken over.', '{n} recurring exceptions in the calendar were not taken over.') +
    ' Please set the federal state and non-working periods under “More › Calendar”.',
  task_calendars: (n) => count(n, '1 task had a calendar of its own. In Takto the calendar of the project applies.', '{n} tasks had a calendar of their own. In Takto the calendar of the project applies.'),
  notes_ignored: (n) => count(n, '1 note on a task was not taken over.', '{n} notes on tasks were not taken over.'),
  custom_fields_ignored: (n) => count(n, '1 value in a custom field was not taken over.', '{n} values in custom fields were not taken over.'),
  links_of_begun_work: (n) =>
    count(n, '1 link on a task already begun contradicted its dates and was left out.', '{n} links on tasks already begun contradicted their dates and were left out.') +
    ' Tasks already begun stand as in the file.',
  dates_kept: (n) =>
    count(n, '1 task was given the date from the file as its earliest start because Takto would otherwise have placed it earlier.', '{n} tasks were given the date from the file as their earliest start because Takto would otherwise have placed them earlier.') +
    ' The earliest start can be removed again at the task.',
  dates_later: (n) =>
    count(n, '1 task lies later in Takto than in the file because its links require it.', '{n} tasks lie later in Takto than in the file because their links require it.') +
    ' In MS Project they were mostly scheduled manually. Please check these dates.',
  mpp_not_read: () =>
    'From .mpp files Takto reads tasks, outline, durations, progress and links. Calendars, resources, baselines and custom fields of the file are not read – please set the calendar under “More › Calendar”.',
  baselines_ignored: (n) => count(n, '1 task had a baseline. It was not taken over.', '{n} tasks had a baseline. It was not taken over.') + ' Create a new baseline in Takto.',
};

/** The sentence for a warning code that has no text of its own. */
export const unknownWarning = (code: string, detail: number): string => `A part of the file was not taken over (${code}: ${detail}).`;

export const importer: typeof importerDe = {
  title: 'Import from MS Project',
  open: 'Import from MS Project',
  intro: 'The file becomes a new project with one schedule. Existing projects stay as they are.',
  file: 'File',
  fileHint: 'Project file (*.mpp, Project 2010 or later) or XML format (*.xml) of Microsoft Project, at most 96 MB.',
  name: 'Name of the project',
  nameHint: 'Leave empty to take the title from the file.',
  submit: 'Import',
  running: 'Importing …',
  discard: 'Discard',
  takenOver: 'Taken over are summary tasks, tasks, milestones, durations, links with lag, progress and the working days of the week. What Takto does not know is listed after the import.',
  mpp: {
    selected: 'It works all the same – save the plan in MS Project as XML:',
    steps: ['Open the .mpp file in Microsoft Project.', 'Choose “File › Save As”.', 'Set the file type to “XML Format (*.xml)” and save.', 'Select the saved .xml file here.'],
    noProject: 'No MS Project at hand? Ask the person who created the plan for the XML file.',
  },
  done: {
    title: 'Import completed',
    text: (project: string) => `The project “${project}” has been created.`,
    groups: (n: number) => (n === 1 ? '1 summary task' : `${n} summary tasks`),
    tasks: (n: number) => (n === 1 ? '1 task' : `${n} tasks`),
    milestones: (n: number) => (n === 1 ? '1 milestone' : `${n} milestones`),
    links: (n: number) => (n === 1 ? '1 link' : `${n} links`),
    warnings: 'Not everything could be taken over',
    warningsHint: 'Please check these points in the plan. The list appears only now.',
    noWarnings: 'Everything from the file was taken over.',
    open: 'Open project',
  },
  errors: {
    mpp_not_supported: 'Takto cannot read this .mpp file.',
    mpp_old_format: 'This file comes from Project 2007 or older. Takto reads .mpp files from Project 2010 onwards.',
    mpp_password: 'This file is protected with a password. Please save it in MS Project without a password or as XML.',
    invalid_mpp_file: 'This file cannot be read. It is damaged or not a project file of MS Project.',
    invalid_import_file: 'This file is not a file from MS Project. Possible are .mpp (Project 2010 or later) and the XML format (*.xml).',
    empty_import_file: 'The file contains no tasks.',
    dependency_cycle: 'The links in the file run in a loop. Please resolve the loop in MS Project and import again.',
    invalid_dependency: 'The plan in the file cannot be calculated. Please check the links in MS Project.',
    upload_too_large: 'The file is too large. At most 96 MB are possible.',
    file: 'The file could not be uploaded. Files up to 96 MB are possible.',
  } as Record<string, string>,
};
