<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Service;

use PHPUnit\Framework\Attributes\DataProvider;
use Test\TestCase;

class MarkdownSectionExtractorTest extends TestCase {
	/**
	 * A document long enough to be shortened: the sections, then 20 sections
	 * that stay the same
	 */
	private static function doc(string ...$sections): string {
		$filler = array_map(fn (int $i) => "## Part $i\n\n" . str_repeat("Filler of part $i. ", 60), range(1, 20));
		return implode("\n\n", [...$sections, ...$filler]) . "\n";
	}

	public function testSendsShortVersionsWholeWithoutAByteOrderMark(): void {
		$this->assertSame(["# Plan\r\n", "# Plans\n"], MarkdownSectionExtractor::extract("\xEF\xBB\xBF# Plan\r\n", "# Plans\n"));
	}

	public function testKeepsTheIntroductionAndTheChangedPartsUnderTheirHeadings(): void {
		$version = fn (int $fee) => self::doc(
			"# Handbook\n\nHow the pilot works.\n\n- [Setup](#setup)\n- [Fees](#fees)",
			"## Setup\n\nInstall it.",
			"## Billing\n\n### Fees\n\nThe fee is $fee EUR.\n\nPaid monthly.",
		);

		$this->assertSame([
			"# Handbook\n\nHow the pilot works.\n\n- [Setup](#setup)\n- [Fees](#fees)\n\n[…]\n\n## Billing\n\n### Fees\n\nThe fee is 50 EUR.\n\n[…]\n",
			"# Handbook\n\nHow the pilot works.\n\n- [Setup](#setup)\n- [Fees](#fees)\n\n[…]\n\n## Billing\n\n### Fees\n\nThe fee is 60 EUR.\n\n[…]\n",
		], MarkdownSectionExtractor::extract($version(50), $version(60)));
	}

	public function testTakesOnlyHeadingsForHeadings(): void {
		$version = fn (int $fee) => self::doc(
			"---\ntitle: Plan\n# draft: true\n---",
			"Setup\n=====",
			"```bash\n# install\nnpm ci\n```",
			"Fees\n----",
			// A thematic break, not the underline of a heading
			"> Quoted note\n---",
			"1. First step\n---",
			"~~~\n## not a heading\n~~~",
			// Inline code, not a fence: the info string of a backtick fence has no backticks
			'```npm ci``` installs the tools.',
			"The fee is $fee EUR.",
		);

		[, $after] = MarkdownSectionExtractor::extract($version(50), $version(60));

		$this->assertSame("---\ntitle: Plan\n# draft: true\n---\n\nSetup\n=====\n\n```bash\n# install\nnpm ci\n```\n\nFees\n----\n\n[…]\n\nThe fee is 60 EUR.\n\n[…]\n", $after);
	}

	public static function dataStarts(): array {
		return [
			'front matter after a byte order mark' => ["\xEF\xBB\xBF---\ntitle: Plan\n# draft: true\n---", "---\ntitle: Plan\n# draft: true\n---"],
			'a rule that nothing closes' => ["---\n\n# Plan", "---\n\n# Plan"],
		];
	}

	#[DataProvider('dataStarts')]
	public function testReadsTheStartAsFrontMatterOnlyWhenItIsClosed(string $start, string $kept): void {
		$version = fn (int $fee) => self::doc($start, "## Fees\n\nThe fee is $fee EUR.");

		[, $after] = MarkdownSectionExtractor::extract($version(50), $version(60));

		$this->assertSame("$kept\n\n## Fees\n\nThe fee is 60 EUR.\n\n[…]\n", $after);
	}

	public function testKeepsOnlyTheLinesAroundAChangeInALongBlock(): void {
		// About 1 MB, one price changed
		$version = fn (int $price) => "# Prices\n\n| # | Item | Price |\n|---|---|---|\n"
			. implode("\n", array_map(fn (int $i) => "| $i | Item $i | " . ($i === 15000 ? $price : $i * 10) . ' EUR |', range(1, 30000))) . "\n";

		[$before, $after] = MarkdownSectionExtractor::extract($version(150000), $version(1));

		$rows = fn (string $price) => "| 14998 | Item 14998 | 149980 EUR |\n| 14999 | Item 14999 | 149990 EUR |\n| 15000 | Item 15000 | $price EUR |\n| 15001 | Item 15001 | 150010 EUR |\n| 15002 | Item 15002 | 150020 EUR |";
		$this->assertSame("# Prices\n\n| # | Item | Price |\n[…]\n" . $rows('150000') . "\n[…]\n", $before);
		$this->assertSame("# Prices\n\n| # | Item | Price |\n[…]\n" . $rows('1') . "\n[…]\n", $after);
	}

	public function testLeavesOutMovedSectionsAndShowsARenamedHeading(): void {
		$this->assertSame(
			["# Guide\n\n## Fees\n\n[…]\n", "# Guide\n\n[…]\n\n## Charges\n\n[…]\n"],
			MarkdownSectionExtractor::extract(
				self::doc('# Guide', "## Fees\n\nThe fee is 50 EUR.", "## Contact\n\nMail us."),
				self::doc('# Guide', "## Contact\n\nMail us.", "## Charges\n\nThe fee is 50 EUR."),
			),
		);
	}

	public function testShortensVersionsThatDifferOnlyInLineEndingsAlike(): void {
		$version = self::doc('# Guide');

		$this->assertSame(["# Guide\n\n[…]\n", "# Guide\n\n[…]\n"], MarkdownSectionExtractor::extract($version, str_replace("\n", "\r\n", $version)));
	}
}
