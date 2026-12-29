import {
  RateLimiterMemory,
  RateLimiterRedis,
} from 'rate-limiter-flexible';
import logger from '../logging/logger.js';

const REDIS_URL =
  process.env.REDIS_URL;

const useRedis =
  process.env.NODE_ENV === 'production' &&
  Boolean(REDIS_URL);

let redis = null;
let redisPromise = null;

async function getRedis() {
  if (redis) {
    return redis;
  }

  if (!redisPromise) {
    redisPromise = import('ioredis')
      .then(({ default: Redis }) => {
        redis = new Redis(
          REDIS_URL,
          {
            enableOfflineQueue: false,
            maxRetriesPerRequest: 1,
            lazyConnect: true,
          },
        );

        redis.on('error', (error) => {
          logger.warn(
            { err: error },
            '[rate-limit] Redis error',
          );
        });

        return redis;
      })
      .catch((error) => {
        redisPromise = null;
        throw error;
      });
  }

  return redisPromise;
}

function buildLimiter(options) {
  if (!useRedis) {
    const limiter =
      new RateLimiterMemory(options);

    return {
      consume: (key) =>
        limiter.consume(key),

      delete: (key) =>
        limiter.delete(key),
    };
  }

  const insuranceLimiter =
    new RateLimiterMemory(options);

  let limiterPromise = null;

  async function getLimiter() {
    if (!limiterPromise) {
      limiterPromise = getRedis()
        .then(
          (storeClient) =>
            new RateLimiterRedis({
              ...options,
              storeClient,
              insuranceLimiter,
            }),
        )
        .catch((error) => {
          limiterPromise = null;
          throw error;
        });
    }

    return limiterPromise;
  }

  return {
    async consume(key) {
      const limiter =
        await getLimiter();

      return limiter.consume(key);
    },

    async delete(key) {
      try {
        const limiter =
          await getLimiter();

        await limiter.delete(key);
      } catch {
        // Redis reset is best-effort.
      }

      try {
        await insuranceLimiter.delete(key);
      } catch {
        // Memory reset is best-effort.
      }
    },
  };
}

export const signInIpLimiter =
  buildLimiter({
    keyPrefix: 'login:ip',
    points: 8,
    duration: 15 * 60,
    blockDuration: 15 * 60,
  });

export const signInUserLimiter =
  buildLimiter({
    keyPrefix: 'login:user',
    points: 8,
    duration: 15 * 60,
    blockDuration: 15 * 60,
  });

export const signInGlobalLimiter =
  buildLimiter({
    keyPrefix: 'login:all',
    points: 50,
    duration: 60,
    blockDuration: 60,
  });

export const signInUaLimiter =
  buildLimiter({
    keyPrefix: 'login:ua',
    points: 10,
    duration: 15 * 60,
    blockDuration: 15 * 60,
  });

export const passwordChangeActorLimiter = buildLimiter({
  keyPrefix: 'password-change:actor',
  points: 5,
  duration: 15 * 60,
});

export const passwordChangeIpLimiter = buildLimiter({
  keyPrefix: 'password-change:ip',
  points: 20,
  duration: 15 * 60,
});

export const passwordResetActorLimiter = buildLimiter({
  keyPrefix: 'password-reset:actor',
  points: 10,
  duration: 15 * 60,
});

export const passwordResetTargetLimiter = buildLimiter({
  keyPrefix: 'password-reset:target',
  points: 5,
  duration: 15 * 60,
});

export const passwordResetIpLimiter = buildLimiter({
  keyPrefix: 'password-reset:ip',
  points: 30,
  duration: 15 * 60,
});

export const usersImportActorLimiter = buildLimiter({
  keyPrefix: 'users-import-preview:actor',
  points: 12,
  duration: 60,
});

export const usersImportIpLimiter = buildLimiter({
  keyPrefix: 'users-import-preview:ip',
  points: 60,
  duration: 60,
});

export const homesImportActorLimiter = buildLimiter({ keyPrefix: 'homes-import-preview:actor', points: 12, duration: 60 });
export const homesImportIpLimiter = buildLimiter({ keyPrefix: 'homes-import-preview:ip', points: 60, duration: 60 });
export const seniorsImportActorLimiter = buildLimiter({ keyPrefix: 'seniors-import-preview:actor', points: 12, duration: 60 });
export const seniorsImportIpLimiter = buildLimiter({ keyPrefix: 'seniors-import-preview:ip', points: 60, duration: 60 });
export const volunteersImportActorLimiter = buildLimiter({ keyPrefix: 'volunteers-import-preview:actor', points: 12, duration: 60 });
export const volunteersImportIpLimiter = buildLimiter({ keyPrefix: 'volunteers-import-preview:ip', points: 60, duration: 60 });
export const birthdaysImportActorLimiter = buildLimiter({ keyPrefix: 'birthdays-import-preview:actor', points: 12, duration: 60 });
export const birthdaysImportIpLimiter = buildLimiter({ keyPrefix: 'birthdays-import-preview:ip', points: 60, duration: 60 });

export function loginKey(userName) {
  return String(userName ?? '')
    .trim()
    .toLowerCase();
}

export async function resetKey(
  limiter,
  key,
) {
  try {
    await limiter.delete(key);
  } catch {
    // Reset failure must not break login.
  }
}
