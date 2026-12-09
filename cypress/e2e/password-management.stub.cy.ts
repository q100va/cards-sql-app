import type { z } from 'zod';
import type { usersSchema } from '../../shared/schemas/user.schema';

type UsersFixture = { data: z.input<typeof usersSchema> };
const API = '**/api';
const original = ' Synthetic original ';
const replacement = 'SyntheticNext123';

function signIn(mustChangePassword: boolean, operations: string[] = [], visitOptions?: Partial<Cypress.VisitOptions>) {
  const user = {
    id: 123,
    userName: 'synthetic-reader',
    firstName: 'Synthetic',
    lastName: 'Reader',
    roleId: 7,
    roleName: 'Reader',
    mustChangePassword,
  };
  cy.intercept('GET', `${API}/auth/permissions`, {
    body: {
      data: operations.map((operation, index) => ({
        id: index + 1,
        roleId: user.roleId,
        operation,
        access: true,
        disabled: false,
      })),
    },
  }).as('passwordPermissions');
  cy.intercept('POST', `${API}/session/sign-in`, {
    body: { data: { user, token: 'synthetic_access_token', expiresIn: 900 } },
  }).as('passwordSignIn');
  cy.visitApp('/session/sign-in', visitOptions);
  cy.get('[data-cy="sign-in-page"]', {
    timeout: Cypress.config('pageLoadTimeout'),
  }).should('be.visible');
  cy.wait('@passwordRefresh', { log: false })
    .its('response.statusCode')
    .should('eq', 401);
  cy.fillMatInput('[data-cy="user-input"]', user.userName);
  cy.fillMatInput('[data-cy="pass-input"]', original, { log: false });
  cy.get('[data-cy="submit-btn"]').click();
  cy.wait('@passwordSignIn', { log: false })
    .its('response.statusCode')
    .should('eq', 200);
}

if (String(Cypress.env('USE_STUBS')) === '1') {
  describe('Password management with synthetic API fixtures', () => {
    beforeEach(() => {
      cy.intercept('POST', `${API}/session/refresh`, {
        statusCode: 401,
        body: { code: 'ERRORS.UNAUTHORIZED', data: null },
      }).as('passwordRefresh');
      cy.intercept('POST', `${API}/client-logs`, {
        statusCode: 204,
        body: null,
      });
    });

    it('keeps the localized profile menu usable on desktop and mobile and retains the language after sign-out and reload', () => {
      cy.viewport(1280, 800);
      cy.intercept('POST', `${API}/session/sign-out`, { body: { data: null } }).as('profileSignOut');
      signIn(false, [], { onBeforeLoad: win => win.localStorage.removeItem('app.lang') });
      cy.location('pathname').should('eq', '/my-profile');
      cy.get('html').should('have.attr', 'lang', 'en');
      cy.title().should('eq', 'Greeting Card');

      for (const width of [1280, 375]) {
        cy.viewport(width, 667);
        cy.get('[data-cy=profileMenu]').should('be.visible').and('have.attr', 'aria-label', 'User menu')
          .should(($trigger) => {
            const rect = $trigger[0].getBoundingClientRect();
            expect(rect.left).to.be.at.least(0);
            expect(rect.right).to.be.at.most(width);
          })
          .find('mat-icon').should('have.class', 'material-icons').and('have.text', 'account_circle');
        cy.get('[data-cy=profileMenu]').click().should('have.attr', 'aria-expanded', 'true');
        cy.get('[data-cy=my-profile-link]').should('be.visible').click();
        cy.get('[data-cy=my-profile]').should('be.visible');
      }

      cy.get('button[aria-label="Language"]').find('mat-icon').should('have.text', 'language');
      cy.get('button[aria-label="Language"]').click();
      cy.contains('[role=menuitem]', 'Русский').click();
      cy.title().should('eq', 'Поздравить открыткой');
      cy.get('[data-cy=profileMenu]').should('have.attr', 'aria-label', 'Меню пользователя');
      cy.get('button[aria-label="Язык"]').click();
      cy.contains('[role=menuitem]', 'English').click();
      cy.get('html').should('have.attr', 'lang', 'en');
      cy.get('button[aria-label="Language"]').click();
      cy.contains('[role=menuitem]', 'Русский').click();
      cy.get('[data-cy=profileMenu]').click();
      cy.contains('[role=menuitem]', 'Выйти').click();
      cy.wait('@profileSignOut');
      cy.location('pathname').should('eq', '/session/sign-in');
      cy.get('html').should('have.attr', 'lang', 'ru');
      cy.reload();
      cy.wait('@passwordRefresh', { log: false, requestTimeout: Cypress.config('pageLoadTimeout') });
      cy.get('[data-cy=sign-in-page]', { timeout: Cypress.config('pageLoadTimeout') }).should('be.visible');
      cy.get('html').should('have.attr', 'lang', 'ru');
      cy.title().should('eq', 'Поздравить открыткой');
      cy.window().its('localStorage').invoke('getItem', 'app.lang').should('eq', 'ru');
      cy.get('[data-cy=user-input]').focus().blur();
      cy.get('[data-cy=user-required]').should('contain.text', 'Поле не может быть пустым');
    });

    for (const mandatory of [false, true]) {
      it(`completes the ${mandatory ? 'mandatory' : 'profile'} password change and returns to sign-in`, () => {
        let attempt = 0;
        cy.intercept('PATCH', `${API}/session/password`, (request) => {
          expect(request.body).to.deep.equal({
            currentPassword: original,
            newPassword: replacement,
          });
          if (++attempt === 1) {
            request.reply({
              statusCode: 422,
              body: {
                code: 'ERRORS.USER.CURRENT_PASSWORD_INVALID',
                data: null,
              },
            });
          } else {
            request.reply({ body: { code: 'SUCCESS.UPDATED', data: null } });
          }
        }).as('selfChange');
        signIn(mandatory);
        if (mandatory) {
          cy.viewport(375, 667);
          cy.location('pathname').should('eq', '/session/password-change');
          cy.get('[data-cy=profileMenu]').should('not.exist');
          cy.get('[data-cy=mandatory-password]')
            .should('have.css', 'background-image')
            .and('include', '/sign-in.jpg');
          cy.get('[data-cy=cancel-password-change]').should('not.exist');
        } else {
          cy.location('pathname').should('eq', '/my-profile');
          cy.get('[data-cy=profileMenu]').click();
          cy.get('[data-cy=my-profile-link]').should('be.visible').click();
          cy.get('[data-cy=my-profile]').should(
            'contain.text',
            'synthetic-reader',
          );
          cy.get('[data-cy=profile-change-password]').click();
          cy.fillMatInput('#password-currentPassword', original, {
            log: false,
          });
          cy.get('button[aria-controls=password-currentPassword]').click();
          cy.get('#password-currentPassword').should(
            'have.attr',
            'type',
            'text',
          );
          cy.get('[data-cy=cancel-password-change]').click();
          cy.get('[data-cy=profile-change-password]').click();
          cy.get('#password-currentPassword', { log: false })
            .should('have.value', '')
            .and('have.attr', 'type', 'password');
          cy.get('@selfChange.all').should('have.length', 0);
        }
        const submit = '[data-cy=password-change-form] button[type=submit]';
        cy.get(submit).should('be.disabled');
        cy.fillMatInput('#password-currentPassword', original, { log: false });
        cy.fillMatInput('#password-newPassword', ' ' + replacement + ' ', {
          log: false,
        });
        cy.fillMatInput('#password-confirmation', replacement, { log: false });
        cy.get(submit).should('be.enabled').click();
        cy.wait('@selfChange', { log: false })
          .its('response.statusCode')
          .should('eq', 422);
        cy.get('[data-cy=password-change-error]').should('be.visible');
        if (!mandatory) {
          cy.get('[data-cy=cancel-password-change]').click();
          cy.get('[data-cy=profile-change-password]')
            .should('be.focused')
            .click();
          cy.get('[data-cy=password-change-error]').should('not.exist');
          cy.get(submit).should('be.disabled');
          cy.fillMatInput('#password-currentPassword', original, {
            log: false,
          });
          cy.fillMatInput('#password-newPassword', ' ' + replacement + ' ', {
            log: false,
          });
          cy.fillMatInput('#password-confirmation', replacement, {
            log: false,
          });
        }
        cy.get(submit).click();
        cy.wait('@selfChange', { log: false })
          .its('response.statusCode')
          .should('eq', 200);
        cy.location('pathname').should('eq', '/session/sign-in');
        cy.get('[data-cy="sign-in-page"]', {
          timeout: Cypress.config('pageLoadTimeout'),
        }).should('be.visible');
        cy.get('[data-cy=password-changed]', { timeout: 10000 })
          .should('be.visible')
          .and(
            'contain.text',
            'Password changed. Sign in with your new password.',
          );
        if (mandatory)
          cy.get('@passwordPermissions.all').should('have.length', 0);
        cy.get('@passwordRefresh.all').should('have.length', 1);
      });
    }

    it('confirms an administrative reset and reveals the temporary password only on request', () => {
      cy.intercept('GET', `${API}/roles/get-roles-names-list`, {
        body: {
          data: [
            { id: 7, name: 'Reader', passwordResetProtected: true },
            { id: 999, name: 'Fixture role', passwordResetProtected: false },
          ],
        },
      }).as('resetRoles');
      cy.intercept('POST', `${API}/users/get-users`, {
        fixture: 'users-permissions.json',
      }).as('resetUsers');
      cy.fixture<UsersFixture>('users-permissions.json').then((fixture) => {
        cy.intercept('GET', `${API}/users/get-user-by-id/71`, {
          body: { data: fixture.data.list[0] },
        }).as('resetTarget');
      });
      const temporaryPassword = 'Ab2'.repeat(8);
      cy.intercept('PATCH', `${API}/users/reset-password`, (request) => {
        expect(request.body).to.deep.equal({ userId: 71 });
        request.reply({
          body: { code: 'SUCCESS.UPDATED', data: { temporaryPassword } },
        });
      }).as('passwordReset');
      signIn(false, [
        'VIEW_FULL_USERS_LIST',
        'EDIT_USER',
        'CHANGE_USER_PASSWORD',
      ]);
      cy.wait('@resetUsers');
      cy.contains('app-users-list tr.mat-mdc-row', 'permission-fixture')
        .find('td.mat-column-actions button')
        .click();
      cy.contains('button.mat-mdc-menu-item', 'open card').click();
      cy.wait('@resetTarget');
      cy.contains('.mat-mdc-dialog-container button', 'Reset password').should(
        'not.exist',
      );
      cy.get('.mat-mdc-dialog-container button[title="Edit"]').click();
      cy.contains('.mat-mdc-dialog-container button', 'Reset password').click();
      cy.get('[data-cy=reset-password-dialog]').should(
        'contain.text',
        'permission-fixture',
      );
      cy.get('@passwordReset.all').should('have.length', 0);
      cy.get('[data-cy=confirm-password-reset]').click();
      cy.wait('@passwordReset', { log: false })
        .its('response.statusCode')
        .should('eq', 200);
      cy.get('[data-cy=temporary-password]').should(
        'not.contain.text',
        temporaryPassword,
      );
      cy.get('[data-cy=reveal-temporary-password]').click();
      cy.get('[data-cy=temporary-password]').should(
        'contain.text',
        temporaryPassword,
      );
      cy.get('[data-cy=close-password-reset]').click();
      cy.get('[data-cy=temporary-password]').should('not.exist');
      cy.get('@passwordReset.all').should('have.length', 1);
    });
  });
}
