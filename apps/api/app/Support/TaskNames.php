<?php

namespace App\Support;

/**
 * Makes names of tasks comparable: "Estrich 2. OG (Haus A)" and "Estrich EG" are the same work.
 * The key drops case, numbers, punctuation, what stands in brackets, the usual words for a place
 * (storey, house, section, axis) and filler words.
 */
class TaskNames
{
    private const PLACES = '(?:\d+\s*\.?\s*(?:og|ug|bg|ba|bt)|eg|dg|ug|og|kg|ebene\s*\S+|haus\s*\S+|achse\s*\S+|bt\s*\S+|ba\s*\S+|bauteil\s*\S+|bauabschnitt\s*\S+|trh\s*\S+|geschoss\s*\S+|top\s*\S+|we\s*\d+|[eu]\d+)';

    private const FILLERS = '(?:und|der|die|das|im|in|für|von|zu|zum|zur|an|am|auf|inkl|incl|ggf|ca|bis|mit|des|den|dem)';

    public static function key(?string $name): string
    {
        $text = mb_strtolower((string) $name);
        $text = (string) preg_replace('/\(.*?\)/u', ' ', $text);
        $text = (string) preg_replace('/(?<![\p{L}\d])'.self::PLACES.'(?![\p{L}\d])/u', ' ', $text);
        $text = (string) preg_replace('/[^\p{L}\s]+/u', ' ', $text);
        $text = (string) preg_replace('/(?<!\p{L})'.self::FILLERS.'(?!\p{L})/u', ' ', $text);
        $text = trim((string) preg_replace('/\s+/u', ' ', $text));

        return mb_substr($text, 0, 191);
    }

    /** A name as shown: without what stands in brackets and without spaces around it. */
    public static function tidy(?string $name): string
    {
        return trim((string) preg_replace('/\s+/u', ' ', (string) $name));
    }
}
