import jwt from 'jsonwebtoken';
import { User } from '../../../models/index.js';

export async function makeAccessToken(roleId, userId = 42) {
  const [user] = await User.findOrCreate({
    where: { id: userId },
    defaults: {
      id: userId, roleId, userName: `auth_fixture_${userId}`,
      firstName: 'Fixture', lastName: 'Actor', password: 'unused-fixture',
    },
  });
  return jwt.sign(
    { sub: String(user.id), roleId, credentialVersion: user.credentialVersion },
    process.env.JWT_ACCESS_SECRET,
    { algorithm: 'HS256', expiresIn: '15m', issuer: 'cards-sql-app', audience: 'web' },
  );
}
