import CustomError from '../shared/customError.js';

export async function consumeCredentialLimit(limiter, key, res) {
  try {
    await limiter.consume(key);
  } catch (failure) {
    if (!Number.isFinite(failure?.msBeforeNext)) throw new CustomError('ERRORS.UNKNOWN', 503);
    const retryAfter = Math.max(1, Math.ceil(failure.msBeforeNext / 1000));
    res.set('Retry-After', String(retryAfter));
    if (res.get('Access-Control-Allow-Origin')) res.append('Access-Control-Expose-Headers', 'Retry-After');
    throw new CustomError('ERRORS.TOO_MANY_ATTEMPTS', 429);
  }
}
