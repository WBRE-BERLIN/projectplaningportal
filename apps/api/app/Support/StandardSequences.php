<?php

namespace App\Support;

/**
 * Runs of work that come back on nearly every building site, to start an organization's list
 * of sequences from. Each package names a standard trade (see StandardTrades), a length in
 * working days and, where useful, its steps. A package follows the one before it; `parallel`
 * starts it together with the one before, `wait` makes it a waiting time without a trade.
 * Lengths are rules of thumb for one flat or one storey: every organization changes them.
 */
class StandardSequences
{
    /** @var list<array{name: string, items: list<array{0: string, 1: ?string, 2: int, steps?: list<string>, parallel?: bool, wait?: bool}>}> */
    public const LIST = [
        ['name' => 'Rohbau Regelgeschoss', 'items' => [
            ['Wände und Stützen', 'Rohbau', 5, 'steps' => ['Einmessen', 'Schalen oder Mauern', 'Bewehren', 'Betonieren']],
            ['Decke schalen und bewehren', 'Rohbau', 5, 'steps' => ['Schalung stellen', 'Einbauteile und Leerrohre', 'Bewehrung verlegen', 'Bewehrungsabnahme']],
            ['Decke betonieren', 'Rohbau', 1],
            ['Aushärtezeit', null, 5, 'wait' => true],
            ['Ausschalen', 'Rohbau', 2],
        ]],
        ['name' => 'Steildach', 'items' => [
            ['Dachstuhl', 'Zimmerer', 5, 'steps' => ['Abbund liefern', 'Richten', 'Aussteifen']],
            ['Unterdach und Lattung', 'Dachdecker', 3],
            ['Eindeckung', 'Dachdecker', 5, 'steps' => ['Eindecken', 'Anschlüsse und Durchdringungen', 'First und Grat']],
            ['Dachentwässerung', 'Dachdecker', 2],
        ]],
        ['name' => 'Fassade mit Wärmedämmung', 'items' => [
            ['Gerüst stellen', 'Fassade', 2],
            ['Dämmung', 'Fassade', 8, 'steps' => ['Untergrund prüfen', 'Sockelschiene', 'Dämmplatten kleben und dübeln']],
            ['Armierung', 'Fassade', 4],
            ['Trockenzeit Armierung', null, 5, 'wait' => true],
            ['Oberputz', 'Fassade', 4],
            ['Trockenzeit Oberputz', null, 2, 'wait' => true],
            ['Anstrich', 'Maler', 3],
            ['Gerüst abbauen', 'Fassade', 2],
        ]],
        ['name' => 'Innenausbau Wohnung', 'items' => [
            ['Ständerwerk', 'Trockenbau', 3, 'steps' => ['Wände anzeichnen', 'Profile stellen', 'Einseitig beplanken']],
            ['Rohinstallation Elektro', 'Elektro', 3, 'steps' => ['Dosen setzen', 'Leitungen ziehen']],
            ['Rohinstallation Sanitär und Heizung', 'Sanitär', 3, 'parallel' => true, 'steps' => ['Leitungen verlegen', 'Druckprobe']],
            ['Wände schließen', 'Trockenbau', 3, 'steps' => ['Dämmung einlegen', 'Zweite Seite beplanken', 'Spachteln']],
            ['Innenputz', 'Innenputz', 3],
            ['Trockenzeit Putz', null, 10, 'wait' => true],
            ['Estrich', 'Estrich', 2, 'steps' => ['Randdämmstreifen', 'Dämmung und Folie', 'Estrich einbringen']],
            ['Trockenzeit Estrich', null, 20, 'wait' => true],
            ['Fliesen', 'Fliesen', 4],
            ['Malerarbeiten', 'Maler', 4, 'steps' => ['Grundieren', 'Decken', 'Wände']],
            ['Bodenbelag', 'Bodenbelag', 3, 'steps' => ['Belegreife messen', 'Spachteln', 'Belag verlegen']],
            ['Türen und Einbauten', 'Tischler', 2],
            ['Feininstallation Elektro', 'Elektro', 1, 'steps' => ['Schalter und Steckdosen', 'Prüfprotokoll']],
            ['Endmontage Sanitär und Heizung', 'Sanitär', 1, 'parallel' => true],
        ]],
        ['name' => 'Bad', 'items' => [
            ['Rohinstallation Sanitär', 'Sanitär', 2, 'steps' => ['Leitungen verlegen', 'Druckprobe']],
            ['Rohinstallation Elektro', 'Elektro', 1],
            ['Vorwände', 'Trockenbau', 2],
            ['Abdichtung', 'Fliesen', 1],
            ['Trockenzeit Abdichtung', null, 1, 'wait' => true],
            ['Fliesen', 'Fliesen', 4, 'steps' => ['Wand', 'Boden', 'Verfugen', 'Silikon']],
            ['Trockenzeit Fugen', null, 2, 'wait' => true],
            ['Endmontage Sanitär', 'Sanitär', 1],
            ['Malerarbeiten', 'Maler', 1],
        ]],
        ['name' => 'Estrich und Bodenbelag', 'items' => [
            ['Estrich', 'Estrich', 2, 'steps' => ['Randdämmstreifen', 'Dämmung und Folie', 'Estrich einbringen']],
            ['Trockenzeit Estrich', null, 20, 'wait' => true],
            ['Belegreife messen', 'Bodenbelag', 1],
            ['Bodenbelag', 'Bodenbelag', 3],
            ['Sockelleisten', 'Tischler', 1],
        ]],
    ];
}
