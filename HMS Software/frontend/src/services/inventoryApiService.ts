import apiClient from './apiClient';
import { queryClient, queryKeys } from '../queryClient';

export interface BackendSupplier {
  id: string;
  name: string;
  contact?: string;
  phone?: string;
  address?: string;
  terms?: string;
  isActive: boolean;
  outstandingBalance: string | number;
}

export interface BackendStockBatch {
  batchNo: string | null;
  expiryDate: string | null;
  costRate: string | number;
  available: string | number;
}

export interface BackendStockItem {
  id: string;
  code: string;
  name: string;
  category?: string;
  unit: string;
  location?: string;
  reorderLevel: string | number;
  currentStock: string | number;
  isLowStock: boolean;
  isActive: boolean;
  activeBatches?: BackendStockBatch[];
}

export const inventoryApiService = {
  // Suppliers
  async getSuppliers(search?: string) {
    // Use cache when no search filter (supplier directory is a stable list)
    if (!search) {
      const cached = queryClient.getQueryData<BackendSupplier[]>(queryKeys.inventory.suppliers());
      if (cached) return cached;
    }
    const res = await apiClient.get<{ data: BackendSupplier[] }>('/inventory/suppliers', {
      params: { search },
    });
    if (!search) {
      queryClient.setQueryData(queryKeys.inventory.suppliers(), res.data.data);
    }
    return res.data.data;
  },

  async createSupplier(data: {
    name: string;
    contact?: string;
    phone?: string;
    address?: string;
    terms?: string;
  }) {
    const res = await apiClient.post<{ data: BackendSupplier }>('/inventory/suppliers', data);
    queryClient.invalidateQueries({ queryKey: queryKeys.inventory.suppliers() });
    return res.data.data;
  },

  async updateSupplier(
    id: string,
    data: Partial<{ name: string; contact: string; phone: string; address: string; terms: string; isActive: boolean }>,
  ) {
    const res = await apiClient.patch<{ data: BackendSupplier }>(`/inventory/suppliers/${id}`, data);
    queryClient.invalidateQueries({ queryKey: queryKeys.inventory.suppliers() });
    return res.data.data;
  },

  async getSupplierLedger(id: string) {
    const res = await apiClient.get<{ data: any }>(`/inventory/suppliers/${id}/ledger`);
    return res.data.data;
  },

  async deleteSupplier(id: string) {
    const res = await apiClient.delete<{ data: any }>(`/inventory/suppliers/${id}`);
    queryClient.invalidateQueries({ queryKey: queryKeys.inventory.suppliers() });
    return res.data.data;
  },

  async paySupplier(id: string, data: { amount: number; paymentMethod: 'PETTY_CASH' | 'MANAGEMENT_DIRECT' | 'ONLINE'; reference?: string }) {
    const res = await apiClient.post<{ data: any }>(`/inventory/suppliers/${id}/payments`, data);
    queryClient.invalidateQueries({ queryKey: queryKeys.inventory.suppliers() });
    queryClient.invalidateQueries({ queryKey: queryKeys.inventory.supplierLedger(id) });
    return res.data.data;
  },

  // Stock Items
  async getStockItems(search?: string) {
    // Cache unfiltered list (60s staleTime for inventory — changes only on purchases/adjustments)
    if (!search) {
      const cached = queryClient.getQueryData<BackendStockItem[]>(queryKeys.inventory.stockItems());
      if (cached) return cached;
    }
    const res = await apiClient.get<{ data: BackendStockItem[] }>('/inventory/items', {
      params: { search },
    });
    if (!search) {
      queryClient.setQueryData(queryKeys.inventory.stockItems(), res.data.data);
    }
    return res.data.data;
  },

  async createStockItem(data: {
    code?: string;
    name: string;
    category?: string;
    unit: string;
    location?: string;
    reorderLevel?: number;
    supplierId?: string;
    initialQuantity?: number;
    unitCost?: number;
  }) {
    const res = await apiClient.post<{ data: BackendStockItem }>('/inventory/items', data);
    queryClient.invalidateQueries({ queryKey: queryKeys.inventory.stockItems() });
    return res.data.data;
  },

  async updateStockItem(
    id: string,
    data: Partial<{ name: string; category: string; unit: string; location: string; reorderLevel: number; isActive: boolean }>,
  ) {
    const res = await apiClient.patch<{ data: BackendStockItem }>(`/inventory/items/${id}`, data);
    queryClient.invalidateQueries({ queryKey: queryKeys.inventory.stockItems() });
    return res.data.data;
  },

  async deleteStockItem(id: string) {
    const res = await apiClient.delete<{ data: any }>(`/inventory/items/${id}`);
    queryClient.invalidateQueries({ queryKey: queryKeys.inventory.stockItems() });
    return res.data.data;
  },

  async getItemLedger(id: string) {
    const res = await apiClient.get<{ data: any }>(`/inventory/items/${id}/ledger`);
    return res.data.data;
  },

  // Purchases (Stock In)
  async createPurchase(data: {
    supplierId: string;
    invoiceReference?: string;
    paymentMethod: 'PETTY_CASH' | 'MANAGEMENT_DIRECT' | 'ONLINE' | 'CREDIT';
    lines: Array<{
      stockItemId: string;
      quantity: number;
      rate: number;
      batchNo?: string;
      expiryDate?: string;
    }>;
  }) {
    const res = await apiClient.post<{ data: any }>('/inventory/purchases', data);
    // Stock quantities change — invalidate stock items + supplier ledger
    queryClient.invalidateQueries({ queryKey: queryKeys.inventory.stockItems() });
    queryClient.invalidateQueries({ queryKey: queryKeys.inventory.suppliers() });
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all() });
    return res.data.data;
  },

  // Department Issues
  async issueToDepartment(data: {
    departmentId: string;
    receivedByName?: string;
    lines: Array<{
      stockItemId: string;
      quantity: number;
    }>;
  }) {
    const res = await apiClient.post<{ data: any }>('/inventory/department-issues', data);
    queryClient.invalidateQueries({ queryKey: queryKeys.inventory.stockItems() });
    queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all() });
    return res.data.data;
  },

  // Department Returns
  async receiveDepartmentReturn(data: {
    departmentRequisitionId: string;
    returnedByName?: string;
    lines: Array<{
      departmentRequisitionLineId: string;
      quantity: number;
      condition: 'USABLE' | 'DAMAGED' | 'EXPIRED';
    }>;
  }) {
    const res = await apiClient.post<{ data: any }>('/inventory/department-returns', data);
    queryClient.invalidateQueries({ queryKey: queryKeys.inventory.stockItems() });
    return res.data.data;
  },

  // Supplier Returns
  async returnToSupplier(data: {
    supplierId: string;
    purchaseOrderId: string;
    reason: string;
    refundMethod: 'SUPPLIER_CREDIT' | 'CASH_REFUND';
    lines: Array<{ stockItemId: string; quantity: number; rate: number }>;
  }) {
    const res = await apiClient.post<{ data: any }>('/inventory/supplier-returns', data);
    queryClient.invalidateQueries({ queryKey: queryKeys.inventory.stockItems() });
    queryClient.invalidateQueries({ queryKey: queryKeys.inventory.suppliers() });
    return res.data.data;
  },

  // Adjustments (Damage/Expiry/Count Correction/Loss/Surplus/Quarantine)
  async createAdjustment(data: {
    stockItemId: string;
    batchNo?: string;
    type: 'DAMAGE' | 'EXPIRY' | 'COUNT_CORRECTION' | 'LOSS' | 'SURPLUS' | 'QUARANTINE';
    direction: 'INCREASE' | 'DECREASE';
    quantity: number;
    reason: string;
    requiresApproval?: boolean;
    supplierId?: string;
  }) {
    const res = await apiClient.post<{ data: any }>('/inventory/adjustments', data);
    queryClient.invalidateQueries({ queryKey: queryKeys.inventory.stockItems() });
    return res.data.data;
  },

  async listAdjustments() {
    const res = await apiClient.get<{ data: any[] }>('/inventory/adjustments');
    return res.data.data;
  },

  // Petty Cash Received (read-only — credited by Admin/Super Admin via fund-requests)
  async listPettyCash() {
    const res = await apiClient.get<{ data: any[] }>('/inventory/petty-cash');
    return res.data.data;
  },

  // Inventory Expenses
  async createInventoryExpense(data: {
    expenseDate?: string;
    category: string;
    amount: number;
    paymentMethod: 'CASH' | 'CARD' | 'BANK' | 'ONLINE';
    payee?: string;
    description?: string;
    reference?: string;
  }) {
    const res = await apiClient.post<{ data: any }>('/inventory/expenses', data);
    return res.data.data;
  },

  async listInventoryExpenses() {
    const res = await apiClient.get<{ data: any[] }>('/inventory/expenses');
    return res.data.data;
  },

  // My cash position — same generic `/cash/balance-sheet` Front Desk uses
  // (frontdeskApiService.getCashBalance), scope-resolved server-side from
  // the caller's own role (inventory.md §7.3, §9 step 2).
  async getCashBalance(period?: { preset?: string; fromDate?: string; toDate?: string }) {
    const res = await apiClient.get<{ data: any }>('/cash/balance-sheet', { params: period });
    return res.data.data;
  },

  // Dashboard KPIs (inventory.md §3, §9 step 10) — one call covers Total
  // Stock Value / Low Stock / Near Expiry / Supplier Payable (point-in-time)
  // plus Stock In / Department Issues for the given period.
  async getInventorySummary(params?: {
    preset?: string;
    fromDate?: string;
    toDate?: string;
    category?: string;
    nearExpiryDays?: number;
  }) {
    const res = await apiClient.get<{ data: any }>('/reports/inventory/summary', { params });
    return res.data.data;
  },
};
