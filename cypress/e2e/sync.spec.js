/**
 * SPDX-FileCopyrightText: 2023 Nextcloud GmbH and Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

import { randUser } from '../utils/index.js'

const user = randUser()

describe('Sync', () => {
	before(() => {
		cy.createUser(user)
	})

	beforeEach(() => {
		cy.login(user)
		cy.uploadTestFile('test.md')
		cy.visit('/apps/files')
		cy.intercept({ method: 'POST', url: '**/apps/text/session/*/sync' }).as('sync')
		// Drop autosaves, so the changes are still unsaved when a test saves them
		cy.intercept({ method: 'POST', url: '**/apps/text/session/*/save' }, (req) => {
			if (req.body.manualSave) {
				req.alias = 'save'
			} else {
				req.destroy()
			}
		})
		cy.openTestFile()
		cy.wait('@sync', { timeout: 10000 })
		cy.getContent().find('h2').should('contain', 'Hello world')
		cy.insertLine('{moveToEnd}* Saving the doc saves the doc state')
		cy.wait('@sync', { timeout: 10000 })
	})

	it('saves the actual file and document state', () => {
		cy.getContent().type('{ctrl+s}')
		cy.wait('@save')
			.its('request.body')
			.should('have.property', 'documentState')
			.should('not.be.empty')
		cy.testName()
			.then((name) => cy.downloadFile(`/${name}.md`))
			.its('data')
			.should('include', 'saves the doc state')
		cy.closeFile()
	})

	it('saves on close', () => {
		cy.closeFile()
		cy.wait('@save')
		cy.testName()
			.then((name) => cy.downloadFile(`/${name}.md`))
			.its('data')
			.should('include', 'saves the doc state')
	})

	it('saves via sendBeacon on unload', () => {
		cy.logout()
		cy.wait('@save').its('response.statusCode').should('eq', 200)
		cy.login(user)
		cy.testName()
			.then((name) => cy.downloadFile(`/${name}.md`))
			.its('data')
			.should('include', 'saves the doc state')
	})

	it('recovers from a short lost connection', () => {
		cy.intercept('**/apps/text/session/**', (req) => req.destroy()).as('dead')
		cy.wait('@dead', { timeout: 30000 })
		cy.get('#editor-container .document-status', { timeout: 30000 }).should(
			'contain',
			'The document could not be loaded.',
		)
		cy.intercept('**/apps/text/session/**', (req) => req.continue()).as('alive')
		cy.wait('@alive', { timeout: 30000 })
		cy.intercept({ method: 'POST', url: '**/apps/text/session/*/sync' }).as('syncAfterRecovery')
		cy.wait('@syncAfterRecovery', { timeout: 30000 })
		cy.get('#editor-container .document-status', { timeout: 30000 }).should(
			'not.contain',
			'The document could not be loaded.',
		)
		// FIXME: There seems to be a bug where typed words maybe lost if not waiting for the new session
		cy.wait('@syncAfterRecovery', { timeout: 10000 })
		cy.insertLine('* more content added after the lost connection')
		cy.wait('@syncAfterRecovery', { timeout: 10000 })
		cy.closeFile()
		cy.testName()
			.then((name) => cy.downloadFile(`/${name}.md`))
			.its('data')
			.should('include', 'after the lost connection')
	})

	it('handles brief network outages', () => {
		cy.intercept('**/apps/text/session/**', (req) => req.destroy()).as('dead')
		cy.wait('@dead', { timeout: 30000 })
		// bring back the network connection
		cy.intercept('**/apps/text/session/**', (req) => {
			req.continue()
		}).as('alive')
		cy.wait('@alive', { timeout: 30000 })
		cy.getContent().type('staying alive')
		cy.getContent().should('contain', 'staying alive')
	})

	it('reconnects via button after a short lost connection', () => {
		cy.intercept('**/apps/text/session/**', (req) => req.destroy()).as('dead')
		cy.wait('@dead', { timeout: 30000 })
		cy.get('#editor-container .document-status', { timeout: 30000 }).should(
			'contain',
			'The document could not be loaded.',
		)
		cy.intercept('**/apps/text/session/**/create').as('create')
		cy.get('#editor-container .document-status').find('button').click()
		// let first attempt fail
		cy.wait('@create', { timeout: 10000 })
		cy.get('#editor-container .document-status', { timeout: 30000 }).should(
			'contain',
			'The document could not be loaded.',
		)
		// bring back the network connection
		cy.intercept('**/apps/text/session/**', (req) => {
			req.continue()
		}).as('alive')
		cy.get('#editor-container .document-status').find('button').click()
		// this is the create request... - now with the alive alias
		cy.wait('@alive', { timeout: 30000 })
			.its('request.body')
			.should('have.property', 'baseVersionEtag')
			.should('not.be.empty')
		cy.getContent().should('contain', 'Hello world')
	})

	it('recovers from a lost and closed connection', () => {
		let reconnect = false
		// block all requests until the session is closed and reopened
		cy.intercept('**/apps/text/session/**', (req) => {
			if (
				req.url.includes('close')
				|| req.url.includes('create')
				|| reconnect
			) {
				req.continue()
				req.alias = 'syncAfterRecovery'
				reconnect = true
			} else {
				req.destroy()
			}
		}).as('sessionRequests')

		cy.wait('@sessionRequests', { timeout: 30000 })
		cy.get('#editor-container .document-status', { timeout: 30000 }).should(
			'contain',
			'The document could not be loaded.',
		)

		// Reconnect button works - it closes and reopens the session
		cy.get('#editor-container .document-status button')
			.contains('Reconnect')
			.click()

		cy.wait('@syncAfterRecovery', { timeout: 60000 })

		cy.get('#editor-container .document-status', { timeout: 30000 }).should(
			'not.contain',
			'The document could not be loaded.',
		)
		// FIXME: There seems to be a bug where typed words maybe lost if not waiting for the new session
		cy.wait('@syncAfterRecovery', { timeout: 10000 })
		cy.insertLine('* more content added after the lost connection')
		cy.wait('@syncAfterRecovery', { timeout: 10000 })
		cy.closeFile()
		cy.testName()
			.then((name) => cy.downloadFile(`/${name}.md`))
			.its('data')
			.should('include', 'after the lost connection')
	})

	it('asks to reload page when document session got cleaned up', () => {
		cy.get('.save-status button').click()
		cy.wait('@save')
		cy.uploadTestFile('test.md')

		cy.getContent().should('not.exist')
		cy.getContent().find('h2').should('contain', 'Hello world')
		cy.getContent().find('li').should('not.exist') // was overwritten after the save
	})

	it('passes the doc content from one session to the next', () => {
		cy.closeFile()
		cy.intercept({ method: 'PUT', url: '**/apps/text/session/**/create' }).as('create')
		cy.openTestFile()
		cy.wait('@create', { timeout: 10000 })
			.its('response.body')
			.should('have.property', 'documentState')
			.should('not.be.empty')
		cy.getContent().find('h2').should('contain', 'Hello world')
		cy.getContent()
			.find('li')
			.should('contain', 'Saving the doc saves the doc state')
		cy.getContent().type('recovered')
		cy.closeFile()
	})

	// regression test #3834
	it('close triggers one close request', () => {
		cy.closeFile()
		// Wait to make sure there is enough time for all close requests to run

		cy.wait(100)
		// reuse @close intercepted in closeFile()
		cy.get('@close.all').should('have.length', 1)
	})
})
