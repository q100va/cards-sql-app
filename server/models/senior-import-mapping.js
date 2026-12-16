import { DataTypes, Model } from 'sequelize';

export default function SeniorImportMappingModel(sequelize) {
  class SeniorImportMapping extends Model {}

  SeniorImportMapping.init({
    legacyObjectId: {
      type: DataTypes.STRING(24),
      allowNull: false,
      primaryKey: true,
      validate: { len: [24, 24], is: /^[0-9a-f]{24}$/ },
    },
    seniorId: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: { model: 'seniors', key: 'id' },
      onDelete: 'RESTRICT',
      onUpdate: 'CASCADE',
    },
  }, {
    sequelize,
    modelName: 'senior_import_mapping',
    tableName: 'senior_import_mappings',
    timestamps: false,
    indexes: [{ name: 'idx_senior_import_mappings_senior_id', fields: ['seniorId'] }],
  });

  return SeniorImportMapping;
}
