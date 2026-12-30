import { expect, jest, test } from '@jest/globals';
import { orderDetailsSchema, orderSchema } from '../../../shared/dist/schemas/order.schema.js';
import { ORDER_SOURCE, ORDER_STATUS } from '../../../shared/dist/constants/orders.js';
import { OCCASION_TYPE } from '../../../shared/dist/constants/occasions.js';

jest.unstable_mockModule('../../models/index.js', () => ({
  Home: {}, Recipient: {}, Senior: {},
  OrderRecipient: { findAll: jest.fn().mockResolvedValue([]) },
}));

const { transformOrder, transformOrderDisplayPart } = await import('../../controllers/ctrl-transform-order.js');

test.each(['Анна-Мария', null, undefined])('separates first name %p from the order display name', async firstName => {
  const order = {
    id: 1, createdAt: new Date(), amount: 1, user: { userName: 'operator' },
    volunteer: { lastName: 'Тестова', firstName, patronymic: 'Ивановна' },
    contact: { content: 'fixture@example.com', type: 'email' },
    occasion: { type: OCCASION_TYPE.BIRTHDAY, year: 2026, month: 5, status: 1 },
    source: ORDER_SOURCE.WEBSITE, status: ORDER_STATUS.ACCEPTED, comment: null,
  };
  const row = orderSchema.parse(transformOrderDisplayPart(order));
  expect(row).not.toHaveProperty('volunteerFirstName');
  expect(row.volunteerName).toBe(firstName ? 'Тестова Анна-Мария Ивановна' : 'Тестова Ивановна');
  const details = orderDetailsSchema.parse(await transformOrder(order));
  expect(details).toEqual({ ...row, volunteerFirstName: firstName ?? null, recipients: [] });
});
