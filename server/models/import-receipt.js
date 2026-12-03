import { DataTypes, Model } from 'sequelize';

export default function ImportReceiptModel(sequelize) {
  class ImportReceipt extends Model {}

  ImportReceipt.init({
    id: { type: DataTypes.UUID, primaryKey: true },
    entityType: { type: DataTypes.STRING(32), allowNull: false },
    actorUserId: { type: DataTypes.INTEGER, allowNull: false },
    idempotencyKeyDigest: { type: DataTypes.CHAR(64), allowNull: false },
    requestDigest: { type: DataTypes.CHAR(64), allowNull: false },
    completedAt: { type: DataTypes.DATE, allowNull: false },
    policyVersion: { type: DataTypes.INTEGER, allowNull: false },
    recordCount: { type: DataTypes.INTEGER, allowNull: false },
    correlationId: { type: DataTypes.UUID, allowNull: false },
  }, {
    sequelize,
    modelName: 'import_receipt',
    tableName: 'import_receipts',
    timestamps: false,
    indexes: [{
      name: 'uq_import_receipts_entity_actor_key',
      unique: true,
      fields: ['entityType', 'actorUserId', 'idempotencyKeyDigest'],
    }],
  });

  return ImportReceipt;
}
