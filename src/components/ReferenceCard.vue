<!--
  - SPDX-FileCopyrightText: 2026 Nextcloud GmbH and Nextcloud contributors
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->

<template>
	<button
		type="button"
		class="reference-card"
		:disabled="disabled"
		:aria-label="ariaLabel"
		@click="$emit('click')">
		<img
			v-if="thumbnailUrl"
			:src="thumbnailUrl"
			alt=""
			class="reference-card__thumbnail">
		<LinkIcon v-else class="reference-card__thumbnail" :size="24" />
		<span class="reference-card__metadata">
			<span class="reference-card__name">{{ name }}</span>
			<span v-if="details" class="reference-card__details">{{ details }}</span>
			<span v-if="context" class="reference-card__details">{{ context }}</span>
		</span>
	</button>
</template>

<script>
import { LinkIcon } from './icons.js'

export default {
	name: 'ReferenceCard',

	components: {
		LinkIcon,
	},

	props: {
		name: {
			type: String,
			required: true,
		},

		details: {
			type: String,
			default: '',
		},

		/**
		 * Where the referenced resource lives, e.g. the folder of a linked file
		 */
		context: {
			type: String,
			default: '',
		},

		thumbnailUrl: {
			type: String,
			default: null,
		},

		ariaLabel: {
			type: String,
			default: null,
		},

		disabled: {
			type: Boolean,
			default: false,
		},
	},

	emits: ['click'],
}
</script>

<style scoped lang="scss">
.reference-card {
	display: flex;
	align-items: center;
	gap: calc(var(--default-grid-baseline) * 2);
	max-width: 100%;
	padding: calc(var(--default-grid-baseline) * 2);
	border: 2px solid var(--color-border);
	border-radius: var(--border-radius-large);
	background: transparent;
	color: var(--color-main-text);
	font: inherit;
	text-align: start;
	cursor: pointer;

	&:disabled {
		cursor: default;
	}

	&__thumbnail {
		flex-shrink: 0;
		width: var(--default-clickable-area);
		height: var(--default-clickable-area);
		object-fit: cover;
		border-radius: var(--border-radius);
	}

	&__metadata {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	&__name,
	&__details {
		line-height: 20px;
		font-weight: normal;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	&__details {
		color: var(--color-text-maxcontrast);
	}
}
</style>
