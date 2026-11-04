<?php

declare(strict_types=1);

/**
 * SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

namespace OCA\Text\Service;

use PHPUnit\Framework\Attributes\DataProvider;
use Test\TestCase;

class VersionSummaryPromptTest extends TestCase {
	private const string BEFORE = "# Plan\n\nThe pilot runs 2 weeks.\n";
	private const string AFTER = "# Plan\n\nThe pilot runs 3 weeks.\n";

	private static function input(string $before = self::BEFORE, string $after = self::AFTER): string {
		return VersionSummaryPrompt::request($before, $after)['input'];
	}

	public function testMarksEachRequestWithANewNonce(): void {
		$first = self::input();
		preg_match_all('/<<<(?:BEGIN|END)-([0-9a-f]{12})>>>/', $first, $nonces);

		$this->assertSame(array_fill(0, 4, $nonces[1][0]), $nonces[1]);
		$this->assertStringContainsString("BEGIN-{$nonces[1][0]}>>>\n" . self::BEFORE . "\n<<<END", $first);
		$this->assertStringNotContainsString($nonces[1][0], self::input());
	}

	public static function dataAnswersWithTheListOfEdits(): array {
		return [
			'list first' => ["<changes>\n- \"2 weeks\" to \"3 weeks\": meaning\n</changes>\n\nThe pilot runs 3 weeks instead of 2.\n</summary>"],
			'list after the summary' => ["The pilot runs 3 weeks instead of 2.\n</summary>\n<changes>\n- \"2 weeks\" to \"3 weeks\": meaning\n</changes>"],
			'list in capitals' => ["<CHANGES>\n- pilot: meaning\n</CHANGES>\nThe pilot runs 3 weeks instead of 2.\n</SUMMARY>"],
			'list cut off after the summary' => ["The pilot runs 3 weeks instead of 2.\n</summary>\n\n<changes>\n- \"2 weeks\""],
			'summary between both tags' => ["<changes>\n- pilot: meaning\n</changes>\n<summary>\nThe pilot runs 3 weeks instead of 2.\n</summary>\n"],
			'list without its opening tag' => ["1. meaning: pilot 2 weeks to 3 weeks\n2. minor: typo\n</changes>\nThe pilot runs 3 weeks instead of 2.\n</summary>"],
		];
	}

	#[DataProvider('dataAnswersWithTheListOfEdits')]
	public function testReadsTheSummaryWithoutTheListOfEdits(string $answer): void {
		$this->assertSame('The pilot runs 3 weeks instead of 2.', VersionSummaryPrompt::summary($answer, self::input()));
	}

	public function testShowsTheAnswerOfCoresFakeProvider(): void {
		$request = VersionSummaryPrompt::request(self::BEFORE, self::AFTER);
		$echo = "This is a fake response message: \n\n- System prompt: " . $request['system_prompt'] . "\n- Input message: " . $request['input'] . "\n- Message history:\n0 messages";

		$this->assertNotNull(VersionSummaryPrompt::summary($echo, $request['input']));
	}

	public static function dataRejectedAnswers(): array {
		return [
			'empty' => ["  \n </summary>"],
			'too long' => [str_repeat('a', 4001) . "\n</summary>"],
			'no closing tag' => ['The pilot runs 3 weeks instead of 2.'],
			'only the list of edits' => ["<changes>\n- pilot: meaning\n</changes>"],
			'cut off in the list of edits' => ["<changes>\n- \"2 weeks\" to"],
			'cut off in the summary' => ["<changes>\n- fee: meaning\n</changes>\nThe fee increases.\n\nFee\n- From 50 EUR to"],
		];
	}

	#[DataProvider('dataRejectedAnswers')]
	public function testRejectsAnswersItCannotShow(string $answer): void {
		$this->assertNull(VersionSummaryPrompt::summary($answer, self::input()));
	}

	public function testShowsASummaryAtTheLengthLimit(): void {
		$this->assertSame(str_repeat('a', 4000), VersionSummaryPrompt::summary(str_repeat('a', 4000) . "\n</summary>", self::input()));
	}

	public function testShowsOnlyLinksTheTextsHave(): void {
		$input = self::input(self::BEFORE . "Docs: https://example.com/docs and https://example.com/миа\n", self::AFTER . "Guide: www.example.com/guide\n");
		foreach ([
			'The guide is at https://example.com/guide.' => true,
			'The guide is at **https://example.com/guide**' => true,
			'The guide is at “https://www.example.com/guide/”' => true,
			'リンクがhttps://example.com/docsからhttps://example.com/guideに変わりました。' => true,
			'ガイドは（https://example.com/guide）に変更' => true,
			'The guide moved to https://example.com/gu1de.' => false,
			'The docs are at https://example.com/doc.' => false,
			'The page moved to https://example.com/мил.' => false,
			'ガイドはhttps://example.com/guide中.evil.example/?q=1に変更' => false,
			'See www.evil.example for details.' => false,
		] as $summary => $shown) {
			$this->assertSame($shown ? $summary : null, VersionSummaryPrompt::summary("$summary\n</summary>", $input), $summary);
		}
	}
}
