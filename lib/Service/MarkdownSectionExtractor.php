<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Service;

/**
 * Shortens two versions of a long Markdown document to the parts that
 * differ, so that a summary of their changes fits what an AI provider reads.
 *
 * The versions are split into blocks: paragraphs, headings, lists, tables,
 * fenced code and front matter. A block that both versions contain is left
 * out of both, wherever it is, so moved text is left out too, and each run
 * of left-out blocks becomes one GAP line. A block that is kept comes with
 * the headings it is under. A long block that changed keeps only the lines
 * around its changes when the other version has a changed block that starts
 * with the same line, as a table with the same header does.
 */
final class MarkdownSectionExtractor {
	/** Versions up to this many bytes are sent whole */
	public const int THRESHOLD = 20_000;
	public const string GAP = '[…]';
	/** The blocks before the second heading are kept while they are this short together */
	private const int INTRO_BYTES = 1_000;
	/** A changed block longer than this keeps only the lines around its changes */
	private const int LONG_BLOCK_BYTES = 2_000;
	private const int CONTEXT_LINES = 2;
	private const string FRONT_MATTER_END = '/^(?:---|\.\.\.)[ \t]*$/';

	/**
	 * Both versions without a byte order mark, each without the blocks the
	 * other contains too when either is longer than THRESHOLD
	 *
	 * @return array{string, string}
	 */
	public static function extract(string $before, string $after): array {
		[$before, $after] = array_map(self::withoutBom(...), [$before, $after]);
		if (max(strlen($before), strlen($after)) <= self::THRESHOLD) {
			return [$before, $after];
		}
		$old = self::blocks($before);
		$new = self::blocks($after);
		$oldChanged = self::changed($old, $new);
		$newChanged = self::changed($new, $old);
		[$oldTexts, $newTexts] = self::shortenLongBlocks($old, $oldChanged, $new, $newChanged);
		return [self::render($old, $oldChanged, $oldTexts), self::render($new, $newChanged, $newTexts)];
	}

	private static function withoutBom(string $text): string {
		return str_starts_with($text, "\xEF\xBB\xBF") ? substr($text, 3) : $text;
	}

	/**
	 * @return list<array{text: string, level: int}> The level of a heading is 1 to 6, of other blocks 0
	 */
	private static function blocks(string $text): array {
		/** @var list<array{text: string, level: int}> $blocks */
		$blocks = [];
		/** @var list<string> $lines */
		$lines = [];
		$level = 0;
		/** Ends the fenced code or front matter the current block is, if it is */
		$closing = null;
		$flush = static function () use (&$blocks, &$lines, &$level): void {
			if ($lines !== []) {
				$blocks[] = ['text' => implode("\n", $lines), 'level' => $level];
			}
			$lines = [];
			$level = 0;
		};
		$all = explode("\n", str_replace("\r\n", "\n", $text));
		// A first rule that no later line closes is not front matter
		$frontMatter = rtrim($all[0]) === '---' && preg_grep(self::FRONT_MATTER_END, array_slice($all, 1)) !== [];
		foreach ($all as $i => $line) {
			if ($closing !== null) {
				$lines[] = $line;
				if (preg_match($closing, $line) === 1) {
					$closing = null;
					$flush();
				}
			} elseif ($i === 0 && $frontMatter) {
				$lines[] = $line;
				$closing = self::FRONT_MATTER_END;
			} elseif (preg_match('/^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/', $line, $fence) === 1) {
				// A backtick fence's info string has no backticks: a line starting with ```code``` is a paragraph
				$flush();
				$lines[] = $line;
				$closing = sprintf('/^ {0,3}%s{%d,}[ \t]*$/', $fence[1][0], strlen($fence[1]));
			} elseif (trim($line) === '') {
				$flush();
			} elseif (preg_match('/^ {0,3}(#{1,6})(?:[ \t]|$)/', $line, $heading) === 1) {
				$flush();
				$lines[] = $line;
				$level = strlen($heading[1]);
				$flush();
			} elseif ($lines !== [] && $level === 0
				&& preg_match('/^ {0,3}(=+|-+)[ \t]*$/', $line, $underline) === 1
				&& preg_match('/^ {0,3}(?:[>|]|[-*+][ \t]|\d+[.)][ \t])/', $lines[0]) !== 1) {
				$lines[] = $line;
				$level = $underline[1][0] === '=' ? 1 : 2;
				$flush();
			} else {
				$lines[] = $line;
			}
		}
		$flush();
		return $blocks;
	}

	/**
	 * Whether each block is missing from the other version, counting a text
	 * the other version has as often as it has it
	 *
	 * @param list<array{text: string, level: int}> $blocks
	 * @param list<array{text: string, level: int}> $others
	 * @return list<bool>
	 */
	private static function changed(array $blocks, array $others): array {
		$left = [];
		foreach ($others as $other) {
			$left[$other['text']] = ($left[$other['text']] ?? 0) + 1;
		}
		$changed = [];
		foreach ($blocks as $block) {
			$found = ($left[$block['text']] ?? 0) > 0;
			if ($found) {
				$left[$block['text']]--;
			}
			$changed[] = !$found;
		}
		return $changed;
	}

	/**
	 * The shortened texts of long changed blocks, by block, for each version
	 *
	 * @param list<array{text: string, level: int}> $old
	 * @param list<bool> $oldChanged
	 * @param list<array{text: string, level: int}> $new
	 * @param list<bool> $newChanged
	 * @return array{array<int, string>, array<int, string>}
	 */
	private static function shortenLongBlocks(array $old, array $oldChanged, array $new, array $newChanged): array {
		$byFirstLine = [];
		foreach ($new as $j => $block) {
			if ($newChanged[$j]) {
				$byFirstLine[explode("\n", $block['text'], 2)[0]][] = $j;
			}
		}
		$oldTexts = [];
		$newTexts = [];
		foreach ($old as $i => $block) {
			$first = explode("\n", $block['text'], 2)[0];
			$j = $oldChanged[$i] && isset($byFirstLine[$first]) ? array_shift($byFirstLine[$first]) : null;
			if ($j !== null && max(strlen($block['text']), strlen($new[$j]['text'])) > self::LONG_BLOCK_BYTES) {
				[$oldTexts[$i], $newTexts[$j]] = self::aroundChanges($block['text'], $new[$j]['text']);
			}
		}
		return [$oldTexts, $newTexts];
	}

	/**
	 * Two texts without the lines they start and end with alike, except their
	 * first line and the lines next to the ones that differ
	 *
	 * @return array{string, string}
	 */
	private static function aroundChanges(string $before, string $after): array {
		$old = explode("\n", $before);
		$new = explode("\n", $after);
		$shorter = min(count($old), count($new));
		$head = 0;
		while ($head < $shorter && $old[$head] === $new[$head]) {
			$head++;
		}
		$tail = 0;
		while ($tail < $shorter - $head && $old[count($old) - 1 - $tail] === $new[count($new) - 1 - $tail]) {
			$tail++;
		}
		$cut = static function (array $lines) use ($head, $tail): string {
			$from = max(0, $head - self::CONTEXT_LINES);
			$to = count($lines) - max(0, $tail - self::CONTEXT_LINES);
			$kept = array_slice($lines, $from, $to - $from);
			if ($from > 0) {
				array_unshift($kept, $lines[0], ...($from > 1 ? [self::GAP] : []));
			}
			if ($to < count($lines)) {
				$kept[] = self::GAP;
			}
			return implode("\n", $kept);
		};
		return [$cut($old), $cut($new)];
	}

	/**
	 * A version as its changed blocks, the headings they are under and a short
	 * introduction, with a GAP line where blocks are left out
	 *
	 * @param list<array{text: string, level: int}> $blocks
	 * @param list<bool> $changed
	 * @param array<int, string> $texts Shortened texts of long blocks
	 */
	private static function render(array $blocks, array $changed, array $texts): string {
		$out = [];
		$last = -1;
		$headings = [];
		$seenHeadings = 0;
		$introBytes = 0;
		foreach ($blocks as $i => $block) {
			if ($block['level'] > 0) {
				$headings = array_values(array_filter($headings, static fn (int $h): bool => $blocks[$h]['level'] < $block['level']));
				$headings[] = $i;
				$seenHeadings++;
			}
			// The introduction ends where a heading follows the title
			$inIntro = $seenHeadings < 2 && ($introBytes += strlen($block['text'])) <= self::INTRO_BYTES;
			if (!$changed[$i] && !$inIntro) {
				continue;
			}
			foreach ([...$headings, $i] as $k) {
				if ($k > $last) {
					if ($k > $last + 1) {
						$out[] = self::GAP;
					}
					$out[] = $texts[$k] ?? $blocks[$k]['text'];
					$last = $k;
				}
			}
		}
		if ($last < count($blocks) - 1) {
			$out[] = self::GAP;
		}
		return implode("\n\n", $out) . "\n";
	}
}
