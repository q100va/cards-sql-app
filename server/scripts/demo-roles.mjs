import { roleDraftSchema } from '../../shared/dist/schemas/role.schema.js';
import { isAdministratorOnlyOperation, MANAGED_OPERATIONS } from '../shared/operations.js';

const reference = ['VIEW_TOPONYM', 'VIEW_FULL_TOPONYMS_LIST'];
const homes = ['VIEW_HOME', 'VIEW_FULL_HOMES_LIST'];
const seniors = ['VIEW_SENIOR', 'VIEW_FULL_SENIORS_LIST'];
const partners = ['VIEW_PARTNER', 'VIEW_FULL_PARTNERS_LIST'];
const volunteers = ['VIEW_VOLUNTEER', 'VIEW_FULL_VOLUNTEERS_LIST'];
const occasions = ['VIEW_FULL_OCCASIONS_LIST'];
const recipients = ['VIEW_FULL_RECIPIENTS_LIST'];
const orders = ['VIEW_ORDER', 'VIEW_FULL_ORDERS_LIST'];
const fullReports = ['VIEW_FULL_REPORTS', 'VIEW_CURRENT_STATISTIC'];

export const demoRoles = {
  Coordinator: {
    description: 'Maintains care facility, partner and resident records and reviews recipient eligibility.',
    grants: [...reference, ...homes, ...seniors, ...partners, ...occasions, ...recipients,
      'ADD_NEW_HOME', 'EDIT_HOME', 'ADD_NEW_PARTNER', 'EDIT_PARTNER', 'ADD_NEW_SENIOR', 'EDIT_SENIOR',
      'BLOCK_SENIOR', 'UNBLOCK_SENIOR', 'VIEW_CURRENT_STATISTIC'],
  },
  Manager: {
    description: 'Plans campaigns, prepares recipient lists and supervises order delivery and reporting.',
    grants: [...reference, ...homes, ...seniors, ...partners, ...volunteers, ...occasions, ...recipients, ...orders,
      ...fullReports, 'ADD_NEW_OCCASION', 'BLOCK_OCCASION', 'UNBLOCK_OCCASION', 'CREATE_RECIPIENTS_LIST',
      'EDIT_RECIPIENTS_LIST', 'ADD_NEW_ORDER', 'EDIT_ORDER', 'EDIT_ORDER_RECIPIENTS', 'FULL_FILTER_NEW_ORDER'],
  },
  Distributor: {
    description: 'Registers volunteers and prepares or updates distribution orders.',
    grants: [...homes, ...volunteers, ...occasions, ...recipients, ...orders,
      'VIEW_LIMITED_TOPONYMS_LIST', 'ADD_NEW_VOLUNTEER', 'EDIT_VOLUNTEER', 'ADD_NEW_ORDER',
      'EDIT_ORDER', 'EDIT_ORDER_RECIPIENTS', 'FULL_FILTER_NEW_ORDER'],
  },
  Dobroru: {
    description: 'Enters requests from the volunteer portal and follows their assigned orders.',
    grants: ['VIEW_LIMITED_TOPONYMS_LIST', 'VIEW_LIMITED_VOLUNTEERS_LIST', 'VIEW_LIMITED_OCCASIONS_LIST',
      'ADD_NEW_ORDER', 'VIEW_ORDER', 'VIEW_LIMITED_ORDERS_LIST'],
  },
  DemoReviewer: {
    description: 'Reads synthetic business records, recipient lists, orders, statistics and reports.',
    grants: [...reference, ...homes, ...seniors, ...partners, ...volunteers, ...occasions, ...recipients,
      ...orders, ...fullReports],
  },
};

export const demoRoleNames = Object.keys(demoRoles);
const supported = new Map(MANAGED_OPERATIONS.map(operation => [operation.operation, operation]));

export function demoRoleGrants(name) {
  const { description, grants } = demoRoles[name];
  roleDraftSchema.parse({ name, description });
  const enabled = new Set(grants);
  for (const code of grants) {
    const operation = supported.get(code);
    if (!operation || operation.accessToAllOps || isAdministratorOnlyOperation(code) ||
        (name === 'DemoReviewer' && !code.startsWith('VIEW_'))) {
      throw new Error('The demo role contains an invalid grant.');
    }
    if (operation.flag === 'FULL') {
      const limited = MANAGED_OPERATIONS.find(item => item.object === operation.object && item.flag === 'LIMITED');
      enabled.add(limited.operation);
    }
  }
  return enabled;
}

export function expectedDemoRoleGrants(name) {
  const enabled = demoRoleGrants(name);
  for (const group of MANAGED_OPERATIONS.filter(operation => operation.accessToAllOps)) {
    const children = MANAGED_OPERATIONS.filter(operation => operation.object === group.object && !operation.accessToAllOps);
    if (!isAdministratorOnlyOperation(group.operation) && children.every(child => enabled.has(child.operation))) {
      enabled.add(group.operation);
    }
  }
  return enabled;
}
