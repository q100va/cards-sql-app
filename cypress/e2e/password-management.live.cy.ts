const api = 'http://localhost:8080/api';
const recipient = 'synthetic-recipient';
let stage = 'startup';

function progress(name: string) {
  cy.then({ log: false }, () => { stage = name; });
}

type Session = { token: string; cookie: string; required: boolean };

function expectStatus(path: string, token: string, status: number) {
  cy.request({ url: api + path, headers: { authorization: 'Bearer ' + token },
    failOnStatusCode: false, log: false }).then(response => expect(response.status).to.equal(status));
}

function capture(body: any, cookieHeader: string | string[] | undefined): Session {
  const cookie = (Array.isArray(cookieHeader) ? cookieHeader[0] : cookieHeader)?.split(';')[0] ?? '';
  expect(Boolean(body?.data?.token && cookie.startsWith('rt=')), 'session was issued').to.equal(true);
  return { token: body.data.token, cookie, required: body.data.user.mustChangePassword };
}

function loginRequest(name: string, password: string, index: number, status = 200) {
  return cy.request({
    method: 'POST', url: api + '/session/sign-in', body: { userName: name, password },
    headers: { 'x-forwarded-for': `192.0.2.${index}`, 'user-agent': `disposable-password-${index}` },
    failOnStatusCode: false, log: false,
  }).then(result => {
    expect(result.status).to.equal(status);
    if (status === 200) return capture(result.body, result.headers['set-cookie']);
    return null;
  });
}

function openCard(name: string) {
  cy.contains('app-users-list tr.mat-mdc-row', name).find('td.mat-column-actions button').click();
  cy.contains('button.mat-mdc-menu-item', /open card/i).click();
}

function loginPage(name: string, secret: () => string, alias: string, index: number) {
  cy.intercept('POST', '**/api/session/sign-in', request => {
    request.headers['x-forwarded-for'] = `192.0.2.${index}`;
  }).as(alias);
  cy.clearCookies({ log: false });
  cy.visitApp('/session/sign-in');
  cy.get('[data-cy="sign-in-page"]', { timeout: Cypress.config('pageLoadTimeout') }).should('be.visible');
  cy.get('[data-cy="user-input"]').type(name);
  cy.then({ log: false }, () => cy.get('[data-cy="pass-input"]', { log: false }).type(secret(), { log: false }));
  cy.get('[data-cy="submit-btn"]').click();
  return cy.wait('@' + alias, { log: false }).then(({ response }) => {
    expect(response?.statusCode).to.equal(200);
    return capture(response?.body, response?.headers['set-cookie']);
  });
}

function replacePassword(current: () => string, next: string, alias: string) {
  cy.intercept('PATCH', '**/api/session/password').as(alias);
  cy.then({ log: false }, () => cy.get('#password-currentPassword', { log: false }).type(current(), { log: false }));
  cy.get('#password-newPassword', { log: false }).type(next, { log: false });
  cy.get('#password-confirmation', { log: false }).type(next, { log: false });
  cy.get('[data-cy=password-change-form] button[type=submit]').click();
  cy.wait('@' + alias, { log: false }).then(({ response }) => expect(response?.statusCode).to.equal(200));
  cy.location('pathname').should('eq', '/session/sign-in');
  cy.get('[data-cy=password-changed]', { timeout: Cypress.config('pageLoadTimeout') }).should('be.visible');
}

if (String(Cypress.env('USE_STUBS')) === '0') {
  describe('Disposable real-stack password management', () => {
    it('verifies account, calendar, reset and session workflows through the real browser and API', () => {
      cy.on('fail', error => {
        const kind = error.name === 'AssertionError' ? 'assertion' : 'browser command';
        error.message = `Password browser stage: ${stage} (${kind}). ${error.message}`;
        throw error;
      });
      const initial = Cypress.env('PHASE_PASSWORD') as string;
      const permanent = 'SyntheticMandatory34';
      const voluntary = 'SyntheticVoluntary56';
      let prior: Session;
      let parallel: Session;
      let issued = '';
      let mandatorySession: Session;
      let ordinarySession: Session;
      let administrator: Session;
      expect(typeof initial === 'string' && initial.length > 10, 'synthetic fixture configuration').to.equal(true);

      progress('administrator sign-in');
      loginRequest(recipient, initial, 21).then(session => { prior = session!; });
      loginRequest(recipient, initial, 22).then(session => { parallel = session!; });
      cy.intercept('POST', '**/api/users/get-users').as('liveUsers');
      loginPage('initial-admin', () => initial, 'adminLogin', 23).then(session => {
        administrator = session;
        cy.request({ url: api + '/auth/permissions', headers: { authorization: 'Bearer ' + session.token }, log: false })
          .then(response => expect(response.body.data.some((grant: any) =>
            grant.operation === 'CHANGE_USER_PASSWORD' && grant.access === true)).to.equal(true));
      });
      cy.location('pathname').should('eq', '/users');
      progress('Users calendar and localization');
      cy.wait('@liveUsers', { log: false }).then(({ response }) => {
        expect(response?.statusCode).to.equal(200);
        expect(response?.body.data.list.every((row: any) => ['email', 'phoneNumber', 'telegram',
          'telegramId', 'telegramPhoneNumber'].every(key => row.orderedContacts[key]?.length > 0)),
        'synthetic rows contain the contacts required by the table contract').to.equal(true);
        expect(response?.body.data.list.some((row: any) => row.userName === 'initial-admin'), 'bootstrap row in real API response').to.equal(true);
      });
      for (const zone of ['America/Los_Angeles', 'Europe/Moscow']) {
        cy.then(() => Cypress.automation('remote:debugger:protocol', {
          command: 'Emulation.setTimezoneOverride', params: { timezoneId: zone },
        }));
        cy.window().then(win => {
          expect(new win.Intl.DateTimeFormat().resolvedOptions().timeZone).to.equal(zone);
          if (zone === 'America/Los_Angeles') expect(new win.Date('2024-02-29T00:00:00Z').getDate()).to.equal(28);
        });
        cy.contains('app-users-list tr.mat-mdc-row', 'initial-admin', { timeout: 20000 }).find('td.mat-column-dateOfStart').should('contain.text', '02/29/2024');
        cy.contains('app-users-list tr.mat-mdc-row', recipient).find('td.mat-column-dateOfStart').should('contain.text', '01/01/2025');
        cy.contains('app-users-list tr.mat-mdc-row', 'synthetic-peer').find('td.mat-column-dateOfStart').should('contain.text', '03/09/2025');
      }
      cy.get('button[aria-label="Language"]').click();
      cy.contains('button.mat-mdc-menu-item', /русский/i).click();
      cy.contains('app-users-list tr.mat-mdc-row', 'initial-admin').find('td.mat-column-dateOfStart').should('contain.text', '29.02.2024');
      cy.get('button[aria-label="Язык"]').click();
      cy.contains('button.mat-mdc-menu-item', /english/i).click();
      cy.get('[data-cy=profileMenu]').click();
      cy.get('[data-cy=nav-roles]').click();
      cy.location('pathname').should('eq', '/roles');
      cy.get('p-table .p-datatable').should('be.visible');
      cy.visitApp('/users');

      progress('privileged target denial');
      openCard('synthetic-peer');
      cy.get('.mat-mdc-dialog-container button[title="Edit"]').click();
      cy.contains('.mat-mdc-dialog-container button', 'Reset password').click();
      cy.intercept('PATCH', '**/api/users/reset-password').as('peerReset');
      cy.get('[data-cy=confirm-password-reset]').click();
      cy.wait('@peerReset', { log: false }).then(({ response }) => {
        expect(response?.statusCode).to.equal(403);
        expect(response?.body.code).to.equal('ERRORS.USER.PASSWORD_RESET_PROTECTED');
      });
      cy.get('[data-cy=temporary-password]').should('not.exist');
      cy.get('[data-cy=close-password-reset]').click();
      cy.get('[data-cy=reset-password-dialog]').should('not.exist');
      cy.get('.mat-mdc-dialog-container button[title="Close"]').click();
      cy.get('.mat-mdc-dialog-container').should('not.exist');

      progress('ordinary reset and disclosure');
      openCard(recipient);
      cy.get('.mat-mdc-dialog-container button[title="Edit"]').click();
      cy.contains('.mat-mdc-dialog-container button', 'Reset password').click();
      cy.intercept('PATCH', '**/api/users/reset-password').as('recipientReset');
      cy.get('[data-cy=confirm-password-reset]').click();
      cy.wait('@recipientReset', { log: false }).then(({ response }) => {
        expect(response?.statusCode).to.equal(200);
        expect(String(response?.headers['cache-control'])).to.equal('no-store');
        issued = response?.body.data.temporaryPassword;
        expect(/^[A-Za-z0-9]{24}$/.test(issued), 'temporary value conforms').to.equal(true);
      });
      cy.get('[data-cy=temporary-password]').then(node => expect(node.text().includes(issued), 'initially masked').to.equal(false));
      cy.get('[data-cy=reveal-temporary-password]').click();
      cy.get('[data-cy=temporary-password]').then(node => expect(node.text().includes(issued), 'explicitly revealed').to.equal(true));
      cy.get('[data-cy=close-password-reset]').click();
      cy.get('[data-cy=temporary-password]').should('not.exist');

      progress('prior session and restriction denial');
      cy.then({ log: false }, () => {
        for (const session of [prior, parallel]) {
          expectStatus('/auth/permissions', session.token, 401);
          cy.request({ method: 'POST', url: api + '/session/refresh', headers: { cookie: session.cookie },
            failOnStatusCode: false, log: false }).then(response => expect(response.status).to.equal(401));
        }
      });
      loginRequest(recipient, initial, 24, 401);
      cy.then({ log: false }, () => {
        const userId = Number(Cypress.env('PHASE_RESTRICTED_ID'));
        expect(Number.isInteger(userId) && userId > 0, 'restricted fixture ID is provisioned').to.equal(true);
        return cy.request({
          method: 'PATCH', url: api + '/users/reset-password', body: { userId },
          headers: { authorization: 'Bearer ' + administrator.token }, log: false,
        }).then(response => {
          expect(response.status).to.equal(200);
          return loginRequest('synthetic-restricted', response.body.data.temporaryPassword, 25, 423);
        });
      });
      loginPage(recipient, () => issued, 'mandatoryLogin', 26).then(session => {
        mandatorySession = session;
        expect(session.required).to.equal(true);
        expectStatus('/auth/permissions', session.token, 403);
        expectStatus('/roles/get-roles', session.token, 403);
      });
      cy.location('pathname').should('eq', '/session/password-change');
      cy.get('[data-cy=profileMenu]').should('not.exist');
      progress('mandatory and voluntary changes');
      replacePassword(() => issued, permanent, 'mandatoryWrite');
      cy.then({ log: false }, () => expectStatus('/auth/permissions', mandatorySession.token, 401));
      loginPage(recipient, () => permanent, 'ordinaryLogin', 27).then(session => {
        ordinarySession = session;
        expect(session.required).to.equal(false);
      });
      cy.location('pathname').should('eq', '/my-profile');
      cy.get('[data-cy=profile-change-password]').click();
      replacePassword(() => permanent, voluntary, 'voluntaryWrite');
      cy.then({ log: false }, () => expectStatus('/auth/permissions', ordinarySession.token, 401));
      loginPage(recipient, () => voluntary, 'finalLogin', 28);
      cy.get('[data-cy=my-profile]').should('contain.text', recipient);
      cy.then({ log: false }, () => { issued = ''; });
    });
  });
}
