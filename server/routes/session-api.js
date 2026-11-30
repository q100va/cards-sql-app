// server/routes/session-api.js

import { Router } from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';

import sequelize from '../database.js';
import { requirePasswordSession } from '../middlewares/check-auth.js';
import CustomError from '../shared/customError.js';
import {
  credentialRole, hasCurrentIdentity, invalidateCredentials, isCredentialVersion, lockCredentialUser,
} from '../security/credential-state.js';
import { validateRequest } from '../middlewares/validate-request.js';
import { signInReqSchema } from '../../shared/dist/schemas/auth.schema.js';
import { selfPasswordChangeSchema } from '../../shared/dist/schemas/user.schema.js';
import { changeOwnPassword } from '../security/password-change.js';

import { auditAuthEvent } from '../audit/audit-auth.js';
import { SECURITY } from '../domain/auth-throttle.js';
import {
  verify,
  DUMMY_ARGON2_HASH,
} from '../security/passwords.mjs';
import {
  signInIpLimiter,
  signInUserLimiter,
  resetKey,
  loginKey,
  signInUaLimiter,
  signInGlobalLimiter,
} from '../security/rate-limit.js';
import {
  mintTokenPair,
  setRefreshCookie,
  clearRefreshCookie,
  ACCESS_TTL_SEC,
  REFRESH_SECRET,
} from '../controllers/token.js';

import {
  User,
  Role,
  RefreshToken,
} from '../models/index.js';


const router = Router();

router.patch('/password', requirePasswordSession, (req, res, next) =>
  changeOwnPassword(req, res, next, selfPasswordChangeSchema),
);

// Verify and parse refresh JWT using the same rules everywhere.
function verifyRefreshToken(
  token,
  {
    ignoreExpiration = false,
  } = {},
) {
  return jwt.verify(
    token,
    REFRESH_SECRET,
    {
      issuer: 'cards-sql-app',
      audience: 'web',
      algorithms: ['HS256'],
      ignoreExpiration,
    },
  );
}

// Sign in: apply rate limits, validate credentials,
// update lockout state, and issue a new token pair.
router.post(
  '/sign-in',
  validateRequest(signInReqSchema),
  async (req, res, next) => {
    const {
      userName,
      password,
    } = req.body ?? {};

    const userKey =
      loginKey(userName);

    const ipKey =
      req.ip;

    const userAgent =
      req.get('user-agent') ?? '';

    const uaKey =
      crypto
        .createHash('sha256')
        .update(userAgent)
        .digest('hex')
        .slice(0, 16);

    // Reject excessive login attempts before querying the database.
    try {
      try {
        await signInUserLimiter.consume(
          userKey,
        );
      } catch (rateLimitError) {
        const retryAfterSec =
          Math.ceil(
            (
              rateLimitError
                ?.msBeforeNext ?? 0
            ) / 1000,
          );

        res.setHeader(
          'Retry-After',
          retryAfterSec,
        );

        await auditAuthEvent(req, {
          event: 'login_blocked',
          reason: 'user_rate_limit',
          entityId: userName,
        });

        return res.status(429).json({
          code:
            'ERRORS.TOO_MANY_ATTEMPTS',
          data: {
            retryAfterSec,
          },
        });
      }

      try {
        await signInIpLimiter.consume(
          ipKey,
        );
      } catch (rateLimitError) {
        const retryAfterSec =
          Math.ceil(
            (
              rateLimitError
                ?.msBeforeNext ?? 0
            ) / 1000,
          );

        res.setHeader(
          'Retry-After',
          retryAfterSec,
        );

        await auditAuthEvent(req, {
          event: 'login_blocked',
          reason: 'ip_rate_limit',
          entityId: userName,
        });

        return res.status(429).json({
          code:
            'ERRORS.TOO_MANY_ATTEMPTS',
          data: {
            retryAfterSec,
          },
        });
      }

      try {
        await signInUaLimiter.consume(
          uaKey,
        );
      } catch (rateLimitError) {
        const retryAfterSec =
          Math.ceil(
            (
              rateLimitError
                ?.msBeforeNext ?? 0
            ) / 1000,
          );

        res.setHeader(
          'Retry-After',
          retryAfterSec,
        );

        await auditAuthEvent(req, {
          event: 'login_blocked',
          reason: 'ua_rate_limit',
          entityId: userName,
        });

        return res.status(429).json({
          code:
            'ERRORS.TOO_MANY_ATTEMPTS',
          data: {
            retryAfterSec,
          },
        });
      }

      try {
        await signInGlobalLimiter.consume(
          'ALL',
        );
      } catch (rateLimitError) {
        const retryAfterSec =
          Math.ceil(
            (
              rateLimitError
                ?.msBeforeNext ?? 0
            ) / 1000,
          );

        res.setHeader(
          'Retry-After',
          retryAfterSec,
        );

        await auditAuthEvent(req, {
          event: 'login_blocked',
          reason: 'global_rate_limit',
        });

        return res.status(429).json({
          code:
            'ERRORS.TOO_MANY_ATTEMPTS',
          data: {
            retryAfterSec,
          },
        });
      }

      // Load authentication state without revealing whether the username exists.
      const user =
        await User.findOne({
          where: {
            userName,
          },
          attributes: [
            'id',
            'userName',
            'firstName',
            'lastName',
            'password',
            'credentialVersion',
            'roleId',
            'isRestricted',
            'failedLoginCount',
            'lockedUntil',
            'bruteWindowStart',
            'bruteStrikeCount',
          ],
          include: [
            {
              model: Role,
              attributes: [
                'id',
                'name',
              ],
            },
          ],
        });

      if (!user) {
        await verify(
          DUMMY_ARGON2_HASH,
          password ?? '',
        );

        await auditAuthEvent(req, {
          event: 'login_failed',
          reason: 'unknown_user',
          entityId: userName,
        });

        return res.status(401).json({
          code:
            'ERRORS.INVALID_AUTHORIZATION',
          data: null,
        });
      }

      const now = new Date();

      if (user.isRestricted) {
        await auditAuthEvent(req, {
          event: 'login_blocked',
          userId: user.id,
          reason: 'user_restricted',
        });

        return res.status(423).json({
          code:
            'ERRORS.ACCOUNT_RESTRICTED',
          data: null,
        });
      }

      if (
        user.lockedUntil &&
        new Date(user.lockedUntil) > now
      ) {
        await auditAuthEvent(req, {
          event: 'login_blocked',
          userId: user.id,
          reason: 'user_locked',
          details: {
            lockedUntil:
              user.lockedUntil,
          },
        });

        return res.status(423).json({
          code:
            'ERRORS.ACCOUNT_LOCKED',
          data: null,
        });
      }

      // Record failed attempts and escalate to lockout or restriction when needed.
      const passwordIsValid =
        await verify(
          user.password,
          password ?? '',
        );

      const outcome = await sequelize.transaction(async (transaction) => {
        const current = await lockCredentialUser(user.id, transaction, { include: [credentialRole()] });
        if (!current || current.userName !== userName || current.password !== user.password ||
            current.credentialVersion !== user.credentialVersion) return { stale: true };
        if (current.isRestricted) return { blocked: 'ERRORS.ACCOUNT_RESTRICTED' };
        const lockedAt = new Date();
        if (current.lockedUntil && new Date(current.lockedUntil) > lockedAt) {
          return { blocked: 'ERRORS.ACCOUNT_LOCKED' };
        }
        if (!passwordIsValid) {
          const failure = await current.registerFailedLogin(lockedAt, SECURITY, { transaction });
          if (failure.events.includes('restricted')) await invalidateCredentials(current, transaction);
          return { failure };
        }
        if (!hasCurrentIdentity(current)) throw new CustomError('ERRORS.USER_WITHOUT_ROLE', 500);
        await current.resetAfterSuccess({ transaction });
        const tokens = await mintTokenPair(current, { ua: userAgent, ip: req.ip, transaction });
        return { current, tokens };
      });

      if (outcome.stale) {
        return res.status(401).json({ code: 'ERRORS.INVALID_AUTHORIZATION', data: null });
      }
      if (outcome.blocked) {
        await auditAuthEvent(req, {
          event: 'login_blocked', userId: user.id,
          reason: outcome.blocked === 'ERRORS.ACCOUNT_RESTRICTED' ? 'user_restricted' : 'user_locked',
        });
        return res.status(423).json({ code: outcome.blocked, data: null });
      }

      if (outcome.failure) {
        const { events, state } = outcome.failure;
        if (
          events.includes('locked')
        ) {
          await auditAuthEvent(req, {
            event: 'user_locked',
            userId: user.id,
            reason:
              'failed_login_threshold',
            details: {
              lockedUntil:
                state.lockedUntil,
            },
          });
        }

        if (
          events.includes('restricted')
        ) {
          await auditAuthEvent(req, {
            event: 'user_restricted',
            userId: user.id,
            reason: 'daily_lockout',
            details: {
              strikeCount:
                state.bruteStrikeCount,
              windowStart:
                state.bruteWindowStart,
            },
          });
        }

        const attemptsLeft =
          events.includes('locked')
            ? 0
            : Math.max(
              0,
              SECURITY.FAILS_TO_LOCK -
              (
                state
                  .failedLoginCount ??
                0
              ),
            );

        await auditAuthEvent(req, {
          event: 'login_failed',
          userId: user.id,
          reason: 'bad_password',
          details: {
            attemptsLeft,
          },
        });

        return res.status(401).json({
          code:
            'ERRORS.INVALID_AUTHORIZATION',
          data: null,
        });
      }

      await resetKey(signInUserLimiter, userKey);
      const { current, tokens: { accessToken, refreshToken } } = outcome;
      setRefreshCookie(
        res,
        refreshToken,
      );

      await auditAuthEvent(req, {
        event: 'login_success',
        userId: current.id,
      });

      return res.status(200).json({
        data: {
          user: {
            id: current.id,
            userName:
              current.userName,
            firstName:
              current.firstName,
            lastName:
              current.lastName,
            roleName:
              current.role?.name ??
              null,
            roleId:
              current.roleId ?? null,
            mustChangePassword: current.mustChangePassword,
          },
          token: accessToken,
          expiresIn:
            ACCESS_TTL_SEC,
        },
      });
    } catch (error) {
      return next(error instanceof CustomError ? error : new CustomError('ERRORS.UNAUTHORIZED', 500));
    }
  },
);

// Rotate the refresh token atomically so the old token cannot be reused.
router.post(
  '/refresh',
  async (req, res, next) => {
    try {
      const raw =
        req.cookies?.rt;

      if (!raw) {
        return res.status(401).json({
          code: 'ERRORS.UNAUTHORIZED',
          data: null,
        });
      }

      let payload;

      try {
        payload =
          verifyRefreshToken(raw);
      } catch {
        clearRefreshCookie(res);

        return res.status(401).json({
          code: 'ERRORS.UNAUTHORIZED',
          data: null,
        });
      }

      const userId =
        Number(payload?.sub);

      const jti =
        payload?.jti;

      if (
        !Number.isInteger(userId) ||
        userId <= 0 ||
        typeof jti !== 'string' ||
        !jti ||
        !isCredentialVersion(payload.credentialVersion)
      ) {
        clearRefreshCookie(res);

        return res.status(401).json({
          code: 'ERRORS.UNAUTHORIZED',
          data: null,
        });
      }

      // Keep the user row locked until refresh rotation commits.
      const result = await sequelize.transaction(async (transaction) => {
        const user = await lockCredentialUser(userId, transaction, { include: [credentialRole()] });
        if (!user) return { ok: false, reason: 'user_not_found' };
        if (user.isRestricted) return { ok: false, reason: 'user_restricted' };
        if (!hasCurrentIdentity(user) || user.credentialVersion !== payload.credentialVersion) {
          return { ok: false, reason: 'credential_stale' };
        }
        const tokenRow =
          await RefreshToken.findOne({
            where: {
              id: jti,
              userId,
            },
            transaction,
            lock:
              transaction
                .LOCK.UPDATE,
          });

        if (!tokenRow) {
          return {
            ok: false,
            reason:
              'token_not_found',
          };
        }

        const now =
          new Date();

        let invalidReason = null;

        if (tokenRow.revokedAt) {
          invalidReason =
            'token_revoked';
        } else if (
          tokenRow.rotatedAt
        ) {
          invalidReason =
            'token_rotated';
        } else if (
          new Date(
            tokenRow.expiresAt,
          ) <= now
        ) {
          invalidReason =
            'token_expired';
        }

        if (invalidReason) {
          return {
            ok: false,
            reason:
              invalidReason,
          };
        }

        const {
          accessToken,
          refreshToken,
        } =
          await mintTokenPair(
            user,
            {
              ua:
                req.get(
                  'user-agent',
                ) ?? null,
              ip: req.ip,
              transaction,
            },
          );

        const newPayload =
          jwt.decode(
            refreshToken,
          );

        const newJti =
          newPayload?.jti;

        if (
          typeof newJti !==
          'string' ||
          !newJti
        ) {
          throw new Error(
            'Invalid refresh token jti',
          );
        }

        tokenRow.rotatedAt =
          now;

        tokenRow.replacedByTokenId =
          newJti;

        await tokenRow.save({
          transaction,
        });

        return {
          ok: true,
          accessToken,
          refreshToken,
        };
      });

      if (!result.ok) {
        await auditAuthEvent(req, {
          event: 'refresh_failed',
          userId,
          reason: result.reason,
        });

        clearRefreshCookie(res);

        return res.status(401).json({
          code: 'ERRORS.UNAUTHORIZED',
          data: null,
        });
      }

      setRefreshCookie(
        res,
        result.refreshToken,
      );

      return res.status(200).json({
        data: {
          accessToken:
            result.accessToken,
          expiresIn:
            ACCESS_TTL_SEC,
        },
      });
    } catch (error) {
      return next(new CustomError('ERRORS.UNAUTHORIZED', 500));
    }
  },
);

// Revoke the current refresh token and clear the browser cookie.
router.post(
  '/sign-out',
  async (req, res, next) => {
    try {
      const raw =
        req.cookies?.rt;

      clearRefreshCookie(res);

      if (raw) {
        try {
          const payload =
            verifyRefreshToken(
              raw,
              {
                ignoreExpiration:
                  true,
              },
            );

          const userId = Number(payload.sub);
          if (Number.isSafeInteger(userId) && userId > 0 &&
              typeof payload.jti === 'string' && isCredentialVersion(payload.credentialVersion)) {
            await sequelize.transaction(async (transaction) => {
              const user = await lockCredentialUser(userId, transaction);
              if (!user || user.credentialVersion !== payload.credentialVersion) return;
              const tokenRow = await RefreshToken.findOne({
                where: { id: payload.jti, userId }, transaction, lock: transaction.LOCK.UPDATE,
              });
              if (tokenRow && !tokenRow.revokedAt) {
                tokenRow.revokedAt = new Date();
                await tokenRow.save({ transaction });
              }
            });
          }
        } catch {
          // Invalid refresh tokens do not block sign-out.
        }
      }

      return res.status(200).json({
        data: null,
      });
    } catch (error) {
      return next(new CustomError('ERRORS.UNAUTHORIZED', 500));
    }
  },
);

// Return the current authenticated user's basic profile.
router.get(
  '/me',
  requirePasswordSession,
  async (req, res, next) => {
    try {
      const user =
        await User.findByPk(
          req.user.id,
          {
            attributes: [
              'id',
              'userName',
              'firstName',
              'lastName',
              'roleId',
              'mustChangePassword',
            ],
            include: [
              {
                model: Role,
                attributes: [
                  'id',
                  'name',
                ],
              },
            ],
          },
        );

      if (!user) {
        return res.status(401).json({
          code: 'ERRORS.UNAUTHORIZED',
          data: null,
        });
      }

      return res.status(200).json({
        data: {
          id: user.id,
          userName:
            user.userName,
          firstName:
            user.firstName,
          lastName:
            user.lastName,
          roleName:
            user.role?.name ?? null,
          roleId:
            user.roleId ?? null,
          mustChangePassword: user.mustChangePassword,
        },
      });
    } catch (error) {
      return next(new CustomError('ERRORS.UNAUTHORIZED', 500));
    }
  },
);

export default router;
