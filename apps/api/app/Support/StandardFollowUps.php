<?php

namespace App\Support;

/**
 * What usually follows a task, as a start for the suggestions: drawn from real construction
 * schedules and tidied by hand. Each entry names the task before, the task after, its usual
 * length in working days and, where it applies, a standard trade (see StandardTrades), a link
 * type other than finish-to-start, a lag, or that it is a waiting time. Lengths are rules of
 * thumb; an organization overrides or hides entries and adds its own.
 */
class StandardFollowUps
{
    /** @var list<array{0: string, 1: string, 2: int, trade?: string, wait?: bool, type?: string, lag?: int}> */
    public const LIST = [
        // Vergabe
        ['Ausführungsplanung', 'Erstellung Ausschreibung', 20],
        ['Erstellung Ausschreibung', 'Angebotsphase', 30],
        ['Ausschreibung', 'Angebotsphase', 30],
        ['Angebotsphase', 'Angebotsauswertung', 5],
        ['Angebotsauswertung', 'Verhandlungsphase', 10],
        ['Verhandlungsphase', 'Vergabe', 5],
        ['Vergabe', 'Werkplanung', 20],
        ['Werkplanung', 'Fertigung', 40],
        ['Fertigung', 'Montage', 10],
        // Rohbau
        ['Abbruch', 'Erdarbeiten', 10, 'trade' => 'Erdbau'],
        ['Entkernung', 'Rohbau', 20, 'trade' => 'Rohbau'],
        ['Aushub', 'Fundamente', 10, 'trade' => 'Rohbau'],
        ['Erdarbeiten', 'Grundleitungen', 5, 'trade' => 'Sanitär'],
        ['Grundleitungen', 'Fundamente', 10, 'trade' => 'Rohbau'],
        ['Fundamente', 'Bodenplatte', 10, 'trade' => 'Rohbau'],
        ['Bodenplatte', 'Wände und Stützen', 10, 'trade' => 'Rohbau'],
        ['Wände und Stützen', 'Decke', 10, 'trade' => 'Rohbau'],
        ['Wände Stützen Unterzüge', 'Decke', 10, 'trade' => 'Rohbau'],
        ['Decke schalen und bewehren', 'Decke betonieren', 1, 'trade' => 'Rohbau'],
        ['Decke betonieren', 'Aushärtezeit', 5, 'wait' => true],
        ['Aushärtezeit', 'Ausschalen', 2, 'trade' => 'Rohbau'],
        ['Schalplanung', 'Bewehrungsplanung', 10],
        ['Rohbau', 'Dachabdichtung', 10, 'trade' => 'Dachdecker'],
        // Dach und Fassade
        ['Dachstuhl', 'Unterdach und Lattung', 3, 'trade' => 'Dachdecker'],
        ['Unterdach und Lattung', 'Eindeckung', 5, 'trade' => 'Dachdecker'],
        ['Dämmung Gefälledämmung', 'Bitumenabdichtung', 3, 'trade' => 'Dachdecker'],
        ['Bitumenabdichtung', 'Kies', 3, 'trade' => 'Dachdecker'],
        ['Dachabdichtung', 'Dachbegrünung', 3, 'trade' => 'Dachdecker'],
        ['Fassadengerüst', 'Dachabdichtung', 5, 'trade' => 'Dachdecker', 'type' => 'SS', 'lag' => 2],
        ['Gerüst stellen', 'Dämmung', 8, 'trade' => 'Fassade'],
        ['Armierung', 'Trockenzeit Armierung', 5, 'wait' => true],
        ['Oberputz', 'Trockenzeit Oberputz', 2, 'wait' => true],
        ['Fenster', 'Innenputz', 5, 'trade' => 'Innenputz'],
        // Ausbau
        ['Ständerwerk', 'Rohinstallation Elektro', 3, 'trade' => 'Elektro'],
        ['Ständerwerk Beplankung einseitig', 'Grobmontage Elektro', 5, 'trade' => 'Elektro'],
        ['Unterkonstruktion', 'Beplankung, Spachteln, Schleifen', 10, 'trade' => 'Trockenbau'],
        ['Trockenbau', 'Grobmontage Elektro', 8, 'trade' => 'Elektro'],
        ['Rohinstallation Elektro', 'Wände schließen', 3, 'trade' => 'Trockenbau'],
        ['Rohinstallation', 'Wände schließen', 3, 'trade' => 'Trockenbau'],
        ['Rohinstallation', 'Innenputz', 5, 'trade' => 'Innenputz'],
        ['Grobmontage', 'Feinmontage', 5],
        ['Rohmontage', 'Endmontage', 5],
        ['Grobinstallation', 'Feininstallation', 5],
        ['Innenputz', 'Trockenzeit Putz', 10, 'wait' => true],
        ['Putzarbeiten', 'Trockenzeit Putz', 10, 'wait' => true],
        ['Trockenzeit Putz', 'Estrich', 2, 'trade' => 'Estrich'],
        ['Estrich', 'Trockenzeit Estrich', 20, 'wait' => true],
        ['Estricharbeiten', 'Trockenzeit Estrich', 20, 'wait' => true],
        ['Einbringen Estrich', 'Trockenzeit Estrich', 20, 'wait' => true],
        ['Trockenzeit Estrich', 'Bodenbelag', 3, 'trade' => 'Bodenbelag'],
        ['Trocknungszeit', 'Bodenbelag', 3, 'trade' => 'Bodenbelag'],
        ['Abdichtung', 'Trockenzeit Abdichtung', 1, 'wait' => true],
        ['Trockenzeit Abdichtung', 'Fliesen', 4, 'trade' => 'Fliesen'],
        ['Fliesen', 'Trockenzeit Fugen', 2, 'wait' => true],
        ['Fliesenarbeiten', 'Trockenzeit Fugen', 2, 'wait' => true],
        ['Spachtelarbeiten', 'Malerarbeiten', 4, 'trade' => 'Maler'],
        ['Anstrich Decke', 'Anstrich Wand', 5, 'trade' => 'Maler'],
        ['Malerarbeiten', 'Bodenbelag', 3, 'trade' => 'Bodenbelag'],
        ['Malerarbeiten', 'Feinmontage Elektro', 2, 'trade' => 'Elektro'],
        ['Bodenbelag', 'Türen und Einbauten', 2, 'trade' => 'Tischler'],
        ['Bodenbelag', 'Sockelleisten', 1, 'trade' => 'Tischler'],
        ['Montage Zargen', 'Montage Türblätter', 2, 'trade' => 'Tischler'],
        // Technik und Abschluss
        ['Feinmontage', 'Inbetriebnahme', 10],
        ['Endmontage', 'Inbetriebnahme', 10],
        ['Inbetriebnahme', 'Sachverständigenabnahmen', 10],
        ['Sachverständigenabnahmen', 'Nutzungsfreigabe', 5],
        ['SV Abnahmen', 'Nutzungsfreigabe', 5],
        ['Nutzungsfreigabe', 'Vorbegehungen', 5],
        ['Vorbegehungen', 'Mängelbeseitigung', 15],
        ['Abnahme', 'Mängelbeseitigung', 15],
        ['Mängelbeseitigung', 'Übergabe', 1],
    ];

    /**
     * @return list<array{after_name: string, after_key: string, name: string, name_key: string, duration_days: int, trade: ?string, is_waiting: bool, link_type: string, lag_days: int}>
     */
    public static function all(): array
    {
        return array_map(fn (array $entry) => [
            'after_name' => $entry[0],
            'after_key' => TaskNames::key($entry[0]),
            'name' => $entry[1],
            'name_key' => TaskNames::key($entry[1]),
            'duration_days' => $entry[2],
            'trade' => $entry['trade'] ?? null,
            'is_waiting' => $entry['wait'] ?? false,
            'link_type' => $entry['type'] ?? 'FS',
            'lag_days' => $entry['lag'] ?? 0,
        ], self::LIST);
    }
}
