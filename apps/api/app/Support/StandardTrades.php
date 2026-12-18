<?php

namespace App\Support;

/**
 * The trades a building project usually has, to start an organization's list from. Where work
 * of a trade is usually followed by a waiting time, its name and a common length in working
 * days are given. The lengths are rules of thumb: material, thickness and weather decide, so
 * every organization can change them.
 */
class StandardTrades
{
    /** @var list<array{name: string, color: int, waiting?: array{0: string, 1: int}}> */
    public const LIST = [
        ['name' => 'Erdbau', 'color' => 2],
        ['name' => 'Rohbau', 'color' => 8, 'waiting' => ['Aushärtezeit', 5]],
        ['name' => 'Zimmerer', 'color' => 2],
        ['name' => 'Dachdecker', 'color' => 4],
        ['name' => 'Fenster', 'color' => 6],
        ['name' => 'Fassade', 'color' => 7, 'waiting' => ['Trockenzeit', 5]],
        ['name' => 'Elektro', 'color' => 5],
        ['name' => 'Sanitär', 'color' => 1],
        ['name' => 'Heizung', 'color' => 4],
        ['name' => 'Lüftung', 'color' => 6],
        ['name' => 'Innenputz', 'color' => 7, 'waiting' => ['Trockenzeit', 10]],
        ['name' => 'Estrich', 'color' => 2, 'waiting' => ['Trockenzeit', 20]],
        ['name' => 'Trockenbau', 'color' => 8, 'waiting' => ['Trockenzeit', 2]],
        ['name' => 'Fliesen', 'color' => 1, 'waiting' => ['Trockenzeit', 2]],
        ['name' => 'Maler', 'color' => 3, 'waiting' => ['Trockenzeit', 1]],
        ['name' => 'Bodenbelag', 'color' => 5],
        ['name' => 'Tischler', 'color' => 3],
        ['name' => 'Schlosser', 'color' => 8],
        ['name' => 'Aufzug', 'color' => 6],
        ['name' => 'Außenanlagen', 'color' => 3],
    ];
}
