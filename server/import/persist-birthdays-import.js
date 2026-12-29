import { Occasion, Order, OrderRecipient, Recipient } from '../models/index.js';

export async function persistBirthdays(plan, transaction, checkDeadline) {
  const options = { transaction, logging: false, skipAudit: true };
  const occasionId = plan.current?.id ?? (await Occasion.create({
    ...plan.occasion, amount: plan.recipients.length,
  }, options)).id;

  async function insert(model, rows, returning) {
    const saved = [];
    for (let start = 0; start < rows.length; start += 500) {
      checkDeadline();
      const batch = rows.slice(start, start + 500);
      const created = await model.bulkCreate(batch, { ...options, validate: true, returning });
      if (created.length !== batch.length) throw new Error('Incomplete birthday import');
      saved.push(...created);
    }
    return saved;
  }

  // Use returned keys, never insertion order, to associate generated IDs.
  const recipients = await insert(Recipient, plan.recipients.map(row => ({ ...row, occasionId })),
    ['id', 'recipientKey', 'plusAmount']);
  const orders = await insert(Order, plan.orders.map(row => ({ ...row, occasionId })), ['id', 'orderKey']);
  const recipientIds = new Map(recipients.map(row => [row.recipientKey, row.id]));
  const orderIds = new Map(orders.map(row => [row.orderKey, row.id]));
  // Recipient totals were verified on the locked plan. Do not run the live issue counter logic.
  const links = await insert(OrderRecipient, plan.links.map(({ orderKey, recipientKey, ...row }) => ({
    ...row, recipientId: recipientIds.get(recipientKey), orderId: orderIds.get(orderKey),
  })), ['id']);
  if (plan.current) {
    await Occasion.increment({ amount: recipients.length }, { ...options, where: { id: occasionId } });
  }
  return { recipients: recipientIds.size, orders: orderIds.size, links: links.length,
    eligiblePluses: recipients.reduce((sum, row) => sum + row.plusAmount, 0) };
}
