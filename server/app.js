// server/app.js

import express from 'express';
import { fileURLToPath } from 'url';
import path, { join } from 'path';
import cookieParser from 'cookie-parser';

import sequelize from './database.js';
import { syncUsersWithCredentialState } from './migrations/sync-users.mjs';
import logger from './logging/logger.js';
import {
  BIRTHDAYS_IMPORT_COMMIT_PATH, BIRTHDAYS_IMPORT_RECEIPT_PATH,
  isPrivateImportRequest, BIRTHDAYS_IMPORT_PREVIEW_PATH, HOMES_IMPORT_PREVIEW_PATH, HOMES_IMPORT_COMMIT_PATH, HOMES_IMPORT_RECEIPT_PATH,
  SENIORS_IMPORT_PREVIEW_PATH, SENIORS_IMPORT_COMMIT_PATH, SENIORS_IMPORT_RECEIPT_PATH,
  USERS_IMPORT_COMMIT_PATH, USERS_IMPORT_PREVIEW_PATH, USERS_IMPORT_RECEIPT_PATH, VOLUNTEERS_API_PATH,
  VOLUNTEERS_IMPORT_COMMIT_PATH, VOLUNTEERS_IMPORT_PREVIEW_PATH, VOLUNTEERS_IMPORT_RECEIPT_PATH,
} from './logging/request-path.js';

import { initAuditHooks } from './audit/audit-hooks.js';
import requestLogger from './middlewares/request-logger.js';
import { correlationId } from './middlewares/correlation-id.js';
import { withRequestContext } from './middlewares/request-context.js';
import {
  handleError,
  notFound,
} from './middlewares/error-handler.js';

import { corsMiddleware } from './cors.js';

import SessionApi from './routes/session-api.js';
import ToponymsApi from './routes/toponyms-api.js';
import FilesApi from './routes/files-api.js';
import UsersApi from './routes/users-api.js';
import { commitUsersImportRoute, previewUsersImportRoute, receiptUsersImportRoute } from './routes/users-import-preview-api.js';
import { commitHomesImportRoute, previewHomesImportRoute, receiptHomesImportRoute } from './routes/homes-import-api.js';
import { commitSeniorsImportRoute, previewSeniorsImportRoute, receiptSeniorsImportRoute } from './routes/seniors-import-api.js';
import { commitBirthdaysImportRoute, previewBirthdaysImportRoute, receiptBirthdaysImportRoute } from './routes/birthdays-import-api.js';
import { commitVolunteersImportRoute, previewVolunteersImportRoute, receiptVolunteersImportRoute } from './routes/volunteers-import-api.js';
import HomesApi from './routes/homes-api.js';
import SeniorsApi from './routes/seniors-api.js';
import PartnersApi from './routes/partners-api.js';
import VolunteersApi from './routes/volunteers-api.js';
import RolesApi from './routes/roles-api.js';
import OccasionsApi from './routes/occasions-api.js';
import OrdersApi from './routes/orders-api.js';
import ReportsApi from './routes/reports-api.js';
import RecipientsApi from './routes/recipients-api.js';
import AuditApi from './routes/audit-api.js';
import ClientLogsApi from './routes/client-logs.js';
import AuthApi from './routes/auth-api.js';
import OpenApiDocs from './routes/openapi-docs.js';

import {
  scheduleAuditCleanup,
} from './retention/scheduler.js';
import {
  runAuditCleanupCatchUp,
} from './retention/startup-catchup.js';

import {
  AuditLog,
  ImportReceipt,
  RefreshToken,
  Locality,
  District,
  Region,
  Country,
  Role,
  UserAddress,
  UserContact,
  User,
  UserSearch,
  RolePermission,
  UserOutdatedName,
  Partner,
  PartnerAddress,
  PartnerContact,
  PartnerOutdatedName,
  PartnerSearch,
  VolunteerAddress,
  Volunteer,
  VolunteerContact,
  VolunteerSearch,
  VolunteerOutdatedName,
  VolunteerSubscription,
  VolunteerCooperation,
  VolunteerInstitute,
  Home,
  HomeAddress,
  HomeContact,
  HomeOutdatedName,
  HomeSearch,
  HomeCoordination,
  HomeUpdateDate,
  Senior,
  SeniorImportMapping,
  SeniorOutdatedName,
  SeniorSearch,
  Occasion,
  Recipient,
  Order,
  OrderRecipient,
} from './models/index.js';

const app = express();

app.set('trust proxy', 1);

// Request infrastructure must run before API routes.
app.use((req, res, next) => {
  if (isPrivateImportRequest(req)) res.set('Cache-Control', 'no-store');
  next();
});
app.use(corsMiddleware);
app.use(correlationId());
app.use(requestLogger);
app.use(withRequestContext);
app.use('/api-docs', OpenApiDocs);

// Run authorization and the bounded raw upload parser before global parsers.
app.post(USERS_IMPORT_PREVIEW_PATH, previewUsersImportRoute);
app.post(USERS_IMPORT_COMMIT_PATH, commitUsersImportRoute);
app.post(USERS_IMPORT_RECEIPT_PATH, receiptUsersImportRoute);
app.post(HOMES_IMPORT_PREVIEW_PATH, previewHomesImportRoute);
app.post(HOMES_IMPORT_COMMIT_PATH, commitHomesImportRoute);
app.post(HOMES_IMPORT_RECEIPT_PATH, receiptHomesImportRoute);
app.post(SENIORS_IMPORT_PREVIEW_PATH, previewSeniorsImportRoute);
app.post(SENIORS_IMPORT_COMMIT_PATH, commitSeniorsImportRoute);
app.post(SENIORS_IMPORT_RECEIPT_PATH, receiptSeniorsImportRoute);
app.post(BIRTHDAYS_IMPORT_PREVIEW_PATH, previewBirthdaysImportRoute);
app.post(BIRTHDAYS_IMPORT_COMMIT_PATH, commitBirthdaysImportRoute);
app.post(BIRTHDAYS_IMPORT_RECEIPT_PATH, receiptBirthdaysImportRoute);
app.post(VOLUNTEERS_IMPORT_PREVIEW_PATH, previewVolunteersImportRoute);
app.post(VOLUNTEERS_IMPORT_COMMIT_PATH, commitVolunteersImportRoute);
app.post(VOLUNTEERS_IMPORT_RECEIPT_PATH, receiptVolunteersImportRoute);
app.use((req, res, next) => isPrivateImportRequest(req) ? notFound(req, res, next) : next());

// Client logs use a smaller payload limit than regular API requests.
app.use(
  '/api/client-logs',
  express.json({
    limit: '256kb',
  }),
  ClientLogsApi,
);

app.use(
  express.json({
    limit: '50mb',
  }),
);

app.use(cookieParser());

app.use(
  express.urlencoded({
    extended: true,
    limit: '50mb',
  }),
);

// Serve public static files.
const __filename =
  fileURLToPath(import.meta.url);

const __dirname =
  path.dirname(__filename);

global.__basedir = __dirname;

const publicAssets = express.static(join(__dirname, '../public'));
app.use((req, res, next) => {
  let requestPath;
  try {
    requestPath = decodeURIComponent(req.path);
  } catch {
    return next();
  }
  // Workbook downloads belong to the guarded API, including legacy local copies.
  if (/\.xlsx?(?:[. :/\\]|$)/i.test(requestPath)) return next();
  return publicAssets(req, res, next);
});

// Health check used by hosting infrastructure.
app.get(
  '/healthz',
  (_req, res) =>
    res
      .status(200)
      .send('ok'),
);

const noCache = (
  _req,
  res,
  next,
) => {
  res.set({
    'Cache-Control':
      'no-cache, no-store, must-revalidate',
    Pragma: 'no-cache',
    Expires: '0',
  });

  return next();
};

// Authentication state and permissions must never be cached.
app.use(
  [
    '/api/auth/permissions',
    '/api/session/me',
  ],
  noCache,
);

// API routes
app.use('/api/session', SessionApi);
app.use('/api/toponyms', ToponymsApi);
app.use('/api/files', FilesApi);
app.use('/api/users', UsersApi);
app.use('/api/homes', HomesApi);
app.use('/api/seniors', SeniorsApi);
app.use('/api/partners', PartnersApi);
app.use(VOLUNTEERS_API_PATH, VolunteersApi);
app.use('/api/roles', RolesApi);
app.use('/api/occasions', OccasionsApi);
app.use('/api/recipients', RecipientsApi);
app.use('/api/orders', OrdersApi);
app.use('/api/reports', ReportsApi);
app.use('/api/audit', AuditApi);
app.use('/api/auth', AuthApi);

// 404 and centralized error handling must be last.
app.use(notFound);
app.use(handleError);

const MODELS_TO_SYNC = [
  Country,
  Region,
  District,
  Locality,

  Role,
  RolePermission,

  User,
  UserContact,
  UserAddress,
  UserSearch,
  UserOutdatedName,

  Partner,
  PartnerContact,
  PartnerAddress,
  PartnerSearch,
  PartnerOutdatedName,

  Volunteer,
  VolunteerContact,
  VolunteerAddress,
  VolunteerSearch,
  VolunteerOutdatedName,
  VolunteerSubscription,
  VolunteerCooperation,
  VolunteerInstitute,

  Home,
  HomeContact,
  HomeAddress,
  HomeSearch,
  HomeOutdatedName,
  HomeCoordination,
  HomeUpdateDate,

  AuditLog,
  ImportReceipt,
  RefreshToken,

  Senior,
  SeniorImportMapping,
  SeniorOutdatedName,
  SeniorSearch,

  Occasion,
  Recipient,
  Order,
  OrderRecipient,
];

export async function initInfrastructure() {
  await sequelize.authenticate();

  logger.info(
    'DB authenticated',
  );

  // Models are already registered by models/index.js.
  // Install audit hooks before application data mutations begin.
  initAuditHooks(sequelize);

  const syncOptions = {
    force: false,
    alter: false,
  };

  // Preserve the existing dependency-safe model sync order.
  for (const Model of MODELS_TO_SYNC) {
    if (Model === User) {
      await syncUsersWithCredentialState(sequelize, User, syncOptions);
      continue;
    }
    await Model.sync(
      syncOptions,
    );
  }

  // Retention jobs are disabled during tests.
  if (
    process.env.NODE_ENV !== 'test'
  ) {
    try {
      await runAuditCleanupCatchUp();
    } catch (error) {
      logger.warn(
        { err: error },
        '[retention] catch-up non-fatal error',
      );
    }

    scheduleAuditCleanup();
  }

  logger.info(
    'All models synced',
  );
}

export default app;
