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
    homesEnvironment: { type: DataTypes.CHAR(64), allowNull: true },
    homesCounts: { type: DataTypes.JSONB, allowNull: true },
    seniorsEnvironment: { type: DataTypes.CHAR(64), allowNull: true },
    seniorsCounts: { type: DataTypes.JSONB, allowNull: true },
    volunteersEnvironment: { type: DataTypes.CHAR(64), allowNull: true },
    volunteersCounts: { type: DataTypes.JSONB, allowNull: true },
    birthdaysEnvironment: { type: DataTypes.CHAR(64), allowNull: true },
    birthdaysCounts: { type: DataTypes.JSONB, allowNull: true },
    volunteersMappings: { type: DataTypes.JSONB, allowNull: true },
  }, {
    sequelize,
    modelName: 'import_receipt',
    tableName: 'import_receipts',
    timestamps: false,
    indexes: [{
      name: 'uq_import_receipts_entity_actor_key',
      unique: true,
      fields: ['entityType', 'actorUserId', 'idempotencyKeyDigest'],
    }, {
      name: 'uq_import_receipts_homes_source', unique: true, fields: ['requestDigest'], where: { entityType: 'homes' },
    }, {
      name: 'uq_import_receipts_seniors_source', unique: true, fields: ['requestDigest'], where: { entityType: 'seniors' },
    }, {
      name: 'uq_import_receipts_volunteers_source', unique: true, fields: ['requestDigest'], where: { entityType: 'volunteers' },
    }, {
      name: 'uq_import_receipts_birthdays_source', unique: true, fields: ['requestDigest'], where: { entityType: 'birthdays' },
    }],
  });

  return ImportReceipt;
}
