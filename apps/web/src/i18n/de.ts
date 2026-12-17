import type { Role } from '../api';

/** German UI texts. English follows the same shape in en.ts once needed. */
export const de = {
  roles: { admin: 'Admin', planner: 'Planer', editor: 'Bearbeiter', viewer: 'Leser', trade: 'Gewerk' } satisfies Record<Role, string>,
  external: 'extern',
  common: { cancel: 'Abbrechen', close: 'Schließen', loading: 'Lädt …', or: 'oder', retry: 'Erneut versuchen' },
  login: {
    title: 'Anmelden',
    microsoft: 'Mit Microsoft anmelden',
    orEmail: 'oder mit E-Mail',
    email: 'E-Mail',
    password: 'Passwort',
    remember: 'Auf diesem Gerät angemeldet bleiben',
    submit: 'Anmelden',
    hosting: 'Hosting in Deutschland · DSGVO-konform',
  },
  invite: {
    title: 'Einladung annehmen',
    text: (org: string) => `${org} lädt Sie zur Zusammenarbeit in Takto ein.`,
    as: 'Ihre Rolle:',
    microsoft: 'Mit Microsoft fortfahren',
    orAccount: 'oder Konto anlegen',
    name: 'Ihr Name',
    setPassword: 'Passwort festlegen',
    passwordHint: 'Mindestens 12 Zeichen.',
    create: 'Konto anlegen und beitreten',
    acceptAs: (name: string) => `Als ${name} beitreten`,
    accountExists: 'Für diese E-Mail-Adresse gibt es bereits ein Konto. Melden Sie sich an, um die Einladung anzunehmen.',
    toLogin: 'Zur Anmeldung',
    invalidTitle: 'Einladung nicht mehr gültig',
    invalidText: 'Der Link ist abgelaufen, wurde zurückgezogen oder bereits verwendet. Bitten Sie um eine neue Einladung.',
    microsoftOnly: 'Diese Organisation erlaubt nur die Anmeldung mit Microsoft.',
  },
  nav: { projects: 'Projekte', members: 'Mitglieder', account: 'Konto', logout: 'Abmelden', organizations: 'Organisationen' },
  home: {
    noProjectsTitle: 'Noch kein Projekt',
    noProjectsText: 'Projekte und Terminpläne folgen im nächsten Schritt.',
    noOrgTitle: 'Keiner Organisation zugeordnet',
    noOrgText: 'Ihr Konto gehört noch zu keiner Organisation. Bitten Sie eine:n Admin um eine Einladung.',
    microsoftTitle: 'Anmeldung mit Microsoft nötig',
    microsoftText: 'Ihre Organisation erlaubt nur die Anmeldung mit Microsoft.',
    needsMicrosoft: 'nur mit Microsoft',
  },
  members: {
    title: 'Mitglieder',
    invite: 'Person einladen',
    person: 'Person',
    role: 'Rolle',
    signIn: 'Anmeldung',
    status: 'Status',
    active: 'Aktiv',
    pending: 'Einladung offen',
    validUntil: (date: string) => `gültig bis ${date}`,
    remove: 'Entfernen',
    revoke: 'Zurückziehen',
    you: 'Sie',
    microsoft: 'Microsoft',
    password: 'Passwort',
    adminOnly: 'Nur Admins können Mitglieder verwalten.',
    dialogTitle: 'Person einladen',
    affiliation: 'Zugehörigkeit',
    internal: 'Intern',
    externalLong: 'Extern (Gewerk / Nachunternehmer)',
    send: 'Einladung senden',
    sentTitle: 'Einladung gesendet',
    sentText: (email: string) => `${email} erhält eine E-Mail mit dem Link. Sie können ihn auch selbst weitergeben:`,
    copy: 'Link kopieren',
    copied: 'Kopiert',
    confirmRemove: (name: string) => `${name} aus der Organisation entfernen?`,
  },
  account: {
    title: 'Konto',
    signInMethods: 'Anmeldewege',
    linkMicrosoft: 'Microsoft-Konto verknüpfen',
    linked: 'Microsoft-Konto verknüpft.',
    microsoftLinked: 'Microsoft verknüpft',
    passwordSet: 'Passwort gesetzt',
  },
  errors: {
    invalid_credentials: 'E-Mail oder Passwort ist falsch.',
    throttled: 'Zu viele Versuche. Bitte warten Sie eine Minute.',
    microsoft_failed: 'Die Anmeldung mit Microsoft ist fehlgeschlagen. Bitte versuchen Sie es erneut.',
    microsoft_unavailable: 'Die Anmeldung mit Microsoft ist noch nicht eingerichtet.',
    no_access: 'Dieses Microsoft-Konto hat keinen Zugang. Sie brauchen eine Einladung – oder verknüpfen Sie es nach der Anmeldung unter „Konto“.',
    account_exists: 'Für diese E-Mail-Adresse gibt es bereits ein Konto. Bitte melden Sie sich zuerst an.',
    invitation_invalid: 'Die Einladung ist nicht mehr gültig.',
    microsoft_in_use: 'Dieses Microsoft-Konto ist bereits mit einem anderen Konto verknüpft.',
    microsoft_required: 'Diese Organisation erlaubt nur die Anmeldung mit Microsoft.',
    last_admin: 'Die Organisation braucht mindestens eine:n Admin.',
    already_member: 'Diese Person ist bereits Mitglied.',
    unknown: 'Das hat nicht geklappt. Bitte versuchen Sie es erneut.',
  } as Record<string, string>,
  validation: { password: 'Mindestens 12 Zeichen.', email: 'Bitte eine gültige E-Mail-Adresse eingeben.' },
};

export const t = de;

export function errorText(code: string | null | undefined): string | null {
  if (!code) return null;
  return t.errors[code] ?? t.errors.unknown;
}

/** `YYYY-MM-DD` → `TT.MM.JJJJ` */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}
