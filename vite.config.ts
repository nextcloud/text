/**
 * SPDX-FileCopyrightText: 2025 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import type { Connect, ViteDevServer } from 'vite'

import { createAppConfig } from '@nextcloud/vite-config'
import path from 'path'
import webpackStats from 'rollup-plugin-webpack-stats'

const rewriteMiddlewarePlugin = {
	name: 'rewriteAssetsUrl',
	configureServer(server: ViteDevServer) {
		server.middlewares.use((req, res, next: Connect.NextFunction): void => {
			const m = req.url?.match(/\/js\/text-(.*)\.mjs$/)
			if (m) {
				if (m[1] === 'text') {
					req.url = req.url?.replace(/\/js\/text-.*.mjs/, '/src/main.js')
				} else {
					req.url = req.url?.replace(
						/\/js\/text-.*.mjs/,
						`/src/${m[1]}.js`,
					)
				}
			}
			next()
		})
	},
}

const config = createAppConfig(
	{
		text: path.join(__dirname, 'src', 'main.js'),
		files: path.join(__dirname, 'src', 'files.ts'),
		public: path.join(__dirname, 'src', 'public.js'),
		viewer: path.join(__dirname, 'src', 'viewer.js'),
		editor: path.join(__dirname, 'src', 'editor.js'),
		init: path.join(__dirname, 'src', 'init.js'),
	},
	{
		createEmptyCSSEntryPoints: true,
		emptyOutputDirectory: {
			additionalDirectories: ['css/'],
		},
		extractLicenseInformation: {
			overwriteLicenses: {
				khroma: 'MIT',
			},
		},
		thirdPartyLicense: false,
		config: {
			base: process.env.BASE,
			resolve: {
				alias: {
					// vue-demi picks its Vue 2 build in a postinstall script, which
					// npmbuildbot skips (npm ci --ignore-scripts)
					'vue-demi': path.join(
						__dirname,
						'node_modules',
						'vue-demi',
						'lib',
						'v2.7',
						'index.mjs',
					),
				},
				dedupe: ['vue'],
			},
			css: {
				modules: {
					localsConvention: 'camelCase',
				},
			},
			plugins: [webpackStats(), rewriteMiddlewarePlugin],
			build: {
				cssCodeSplit: true,
				rollupOptions: {
					output: {
						manualChunks: (id) => {
							// Make the emoji related dependencies a custom chunk to reduce the size of the RichText chunk
							if (
								id.includes('emoji-mart-vue')
								|| id.includes('emoji-datasource')
							) {
								return 'emoji-picker'
							}
						},
					},
				},
			},
			server: {
				allowedHosts: [
					'host.docker.internal',
					'localhost',
					'nextcloud.local',
				],
			},
		},
	},
)

export default config
