import {
  Component,
  DestroyRef,
  inject,
  signal,
  WritableSignal,
} from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { Table, TableLazyLoadEvent, TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { InputIcon } from 'primeng/inputicon';
import { IconField } from 'primeng/iconfield';
import { TreeSelect } from 'primeng/treeselect';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatGridListModule } from '@angular/material/grid-list';
import { MatMenuModule } from '@angular/material/menu';
import { MultiSelectModule } from 'primeng/multiselect';
import { InputTextModule } from 'primeng/inputtext';
import { TooltipModule } from 'primeng/tooltip';
import { OrderService } from '../../services/order.service';
import { ConfirmationService, TreeNode } from 'primeng/api';
import { MessageWrapperService } from '../../services/message.service';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { BehaviorSubject, combineLatest, finalize, map, Observable, startWith } from 'rxjs';
import { OccasionNode, Order } from '../../../../shared/schemas/order.schema';
import { ORDER_SOURCES, ORDER_STATUSES } from '../../../../shared/constants/orders';
import { MONTHS_BY_ID, OCCASION_TYPES_BY_ID } from '../../../../shared/constants/occasions';
import { HasOpDirective } from '../../directives/has-op.directive';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DateUtilsService } from '../../services/date-utils.service';

@Component({
  selector: 'app-orders-list',
  imports: [
    FormsModule,
    MatCardModule,
    MatButtonModule,
    MatGridListModule,
    MatIconModule,
    MatMenuModule,
    TableModule,
    ButtonModule,
    TreeSelect,
    IconField,
    InputIcon,
    CommonModule,
    MultiSelectModule,
    InputTextModule,
    TooltipModule,
    TranslateModule,
    HasOpDirective,
    AsyncPipe,
  ],
  templateUrl: './orders-list.component.html',
  styleUrl: './orders-list.component.css',
})
export class OrdersListComponent {
  private readonly destroyRef = inject(DestroyRef);
  private readonly orderService = inject(OrderService);
  private readonly confirmationService = inject(ConfirmationService);
  private readonly msgWrapper = inject(MessageWrapperService);
  readonly translateService = inject(TranslateService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly dateUtils = inject(DateUtilsService);

  userId: number | null = null;

  isLoading = signal<boolean>(false);
  private pageRequestIntent = 0;
  totalRecords = 0;
  orders!: Order[];
  filters: Record<
    string,
    {
      value: string | boolean | number;
      matchMode: string;
      operator: string;
    }[]
  > = {};
  searchValue: string | undefined;
  selectedUsers = signal<number[]>([]);
  selectedStatuses = signal<number[]>([]);
  selectedSources = signal<number[]>([]);
  selectedNodes = signal<TreeNode[]>([]);

  private rawUserOptions$ = new BehaviorSubject<
    { id: number; userName: string }[]
  >([]);
  private rawStatusOptions$ = new BehaviorSubject<
    { value: number; label: string }[]
  >([]);
  private rawSourceOptions$ = new BehaviorSubject<
    { value: number; label: string }[]
  >([]);
  private rawOccasionNodes$ = new BehaviorSubject<OccasionNode[]>([]);
  private readonly languageChanges$ = this.translateService.onLangChange.pipe(startWith(null));

  readonly userOptions$ = this.rawUserOptions$.pipe(
    map((users) =>
      users.map((user) => ({
        label: user.userName,
        value: user.id,
      })),
    ),
  );
  readonly statusOptions$ = this.translateFilterOptions(this.rawStatusOptions$, ORDER_STATUSES);
  readonly sourceOptions$ = this.translateFilterOptions(this.rawSourceOptions$, ORDER_SOURCES);
  readonly nodes$ = combineLatest([this.rawOccasionNodes$, this.languageChanges$]).pipe(
    map(([nodes]) => nodes.map((node) => this.translateOccasionNode(node))),
  );

  private translateFilterOptions(
    options$: Observable<{ value: number; label: string }[]>,
    metadata: Record<number, { key: string } | undefined>,
  ) {
    return combineLatest([options$, this.languageChanges$]).pipe(
      map(([options]) => options.map((option) => {
        const key = metadata[option.value]?.key;
        return key ? { ...option, label: this.translateService.instant(key) } : option;
      })),
    );
  }

  private translateOccasionNode(node: OccasionNode): OccasionNode {
    const { type, month, year } = node.data;
    const key = year !== null ? null : month === null
      ? OCCASION_TYPES_BY_ID[type]?.nameKey
      : MONTHS_BY_ID[month]?.optionKey;
    return {
      ...node,
      label: key ? this.translateService.instant(key) : node.label,
      children: node.children?.map((child) => this.translateOccasionNode(child)),
    };
  }

  ngOnInit() {
    const userIdParam = this.route.snapshot.paramMap.get('userId');
    this.userId = userIdParam ? Number(userIdParam) : null;
  }

  loadOrders(event: TableLazyLoadEvent): void {
    const intent = ++this.pageRequestIntent;
    this.filters = this.normalizePrimeFilters(event.filters);

    const query = {
      offset: event.first ?? 0,
      limit: event.rows ?? 20,
      sortField: event.sortField,
      sortOrder: event.sortOrder,
      searchValue: this.searchValue,
      filters: this.filters,
    };
    this.isLoading.set(true);
    this.orderService
      .getOrders(query)
      .pipe(
        finalize(() => {
          if (intent === this.pageRequestIntent) this.isLoading.set(false);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (res) => {
          if (intent !== this.pageRequestIntent) return;
          this.orders = res.data.list;
          this.totalRecords = res.data.length;
          this.rawUserOptions$.next(res.data.options.users);
          this.rawStatusOptions$.next(res.data.options.statuses);
          this.rawSourceOptions$.next(res.data.options.sources);
          this.rawOccasionNodes$.next(res.data.options.nodes);
        },
        error: (err) => {
          if (intent !== this.pageRequestIntent) return;
          this.msgWrapper.handle(err, {
            source: 'OrdersList',
            stage: 'getOrdersByOccasion',
            query,
          });
        },
      });
  }

  onSearchEnter(dt: Table) {
    this.loadOrders({
      first: 0,
      rows: dt.rows ?? 20,
      sortField: dt.sortField,
      sortOrder: dt.sortOrder,
      filters: dt.filters,
    });
  }

  onMultiFilterChange(
    value: number[] | null,
    selectedSignal: WritableSignal<number[]>,
    filter: (value: number[] | null) => void,
  ): void {
    const next = value ?? [];
    selectedSignal.set(next);
    filter(next.length ? next : null);
  }

  onOccasionFilterChange(
    value: TreeNode[] | null,
    selectedNodes: WritableSignal<TreeNode[]>,
    filter: (value: TreeNode[] | null) => void,
  ): void {
    const next = value ?? [];
    selectedNodes.set(next);
    const selectedOccasions = value?.map((node) => node.data) ?? [];

    filter(selectedOccasions.length ? selectedOccasions : null);
  }

  private normalizePrimeFilters(filters: any) {
    const result: Record<
      string,
      {
        value: string | boolean | number;
        matchMode: string;
        operator: string;
      }[]
    > = {};
    const normalizedFilters = { ...(filters ?? {}) };

    if (this.userId) {
      normalizedFilters.userId = [
        {
          value: this.userId,
          matchMode: 'equals',
          operator: 'and',
        },
      ];
    }

    for (const [field, meta] of Object.entries(normalizedFilters)) {
      const metaArray = Array.isArray(meta)
        ? meta.filter(
            (m) => m.value !== null && m.value !== undefined && m.value !== '',
          )
        : [];

      if (metaArray.length) {
        result[field] = [...metaArray];
      }
    }
    return result;
  }

  clear(dt: Table) {
    this.searchValue = '';
    this.selectedUsers.set([]);
    this.selectedStatuses.set([]);
    this.selectedSources.set([]);
    this.selectedNodes.set([]);
    dt.reset();
  }


  getOrderOccasionName(order: Order): string {
    return String(order.occasion ?? '')
      .split(' ')
      .filter(Boolean)
      .map((part) =>
        /^\d+$/.test(part) ? part : this.translateService.instant(part),
      )
      .join(' ');
  }

  onUpdateOrderStatusClick(orderId: number, dt: Table, status: 1 | 2 | 3 | 4) {
    this.isLoading.set(true);
    this.orderService
      .updateOrderStatus(orderId, status)
      .pipe(
        finalize(() => this.isLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (res) => {
          this.loadOrders({
            first: 0,
            rows: dt.rows ?? 20,
            sortField: dt.sortField,
            sortOrder: dt.sortOrder,
            filters: dt.filters,
          });
        },
        error: (err) =>
          this.msgWrapper.handle(err, {
            source: 'OrdersList',
            stage: 'onUpdateOrderStatusClick',
            orderId,
            status,
          }),
      });
  }

  onViewOrderClick(orderId: number): void {
    this.router.navigate(['/orders/order', orderId, this.userId ?? 0]);
  }

  onDeleteOrderClick(orderId: number, dt: Table) {
    this.confirmationService.confirm({
      message: this.translateService.instant('PRIME_CONFIRM.DELETE_ORDER'),
      header: this.translateService.instant('PRIME_CONFIRM.WARNING_HEADER'),
      closable: true,
      closeOnEscape: true,
      icon: 'pi pi-exclamation-triangle',
      rejectButtonProps: {
        label: this.translateService.instant('PRIME_CONFIRM.REJECT'),
      },
      acceptButtonProps: {
        label: this.translateService.instant('PRIME_CONFIRM.ACCEPT'),
        severity: 'secondary',
        outlined: true,
      },
      accept: () => this.deleteOrder(orderId, dt),
    });
  }

  deleteOrder(orderId: number, dt: Table) {
    this.isLoading.set(true);

    this.orderService
      .deleteOrder(orderId)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (res) => {
          this.loadOrders({
            first: 0,
            rows: dt.rows ?? 20,
            sortField: dt.sortField,
            sortOrder: dt.sortOrder,
            filters: dt.filters,
          });
        },
        error: (err) => {
          this.isLoading.set(false);
          this.msgWrapper.handle(err, {
            source: 'OrdersList',
            stage: 'deleteOrder',
            orderId,
          });
        },
      });
  }
}
