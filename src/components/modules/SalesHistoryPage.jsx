import React, { useState, useEffect, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { CalendarDays, Trash2, Edit, ChevronLeft, ChevronRight, Wallet, Loader2, FileText, CloudOff, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/ui/use-toast';
import { formatCurrency, formatDateTime, getArgentinaDate } from '@/lib/utils';
import { supabase } from '@/lib/customSupabaseClient';
import { useAuth } from '@/contexts/AuthContext';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";

// Offline Imports
import { useOffline } from "@/contexts/OfflineContext";
import {
  cachePaymentMethods,
  cacheBranches,
  getPaymentMethodsByBranch,
  getBranchById,
} from "@/lib/offlineDb";
import { getLocalSalesForBranch, mergeSales } from "@/lib/offlineSalesHistory";

const formatNumberWithDots = (num) => {
  if (num === undefined || num === null || num === '') return '';
  const digits = num.toString().replace(/\D/g, "");
  if (!digits) return '';
  return Number(digits).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
};

const parseNumberFromDots = (str) => {
  const digits = (str || "").toString().replace(/\D/g, "");
  return digits ? Number(digits) : 0;
};

const getItemUnitCost = (item, productCostMap = {}) => {
  const fromMap = item?.product_id ? productCostMap[item.product_id] : undefined;
  const rawCost =
    fromMap ??
    item?.cost ??
    item?.unit_cost ??
    item?.products?.cost ??
    0;
  const parsed = Number(rawCost);
  return Number.isFinite(parsed) ? parsed : 0;
};

const SalesHistoryPage = () => {
  const { branchId } = useParams();
  const { user } = useAuth();
  const { online } = useOffline();

  const [sales, setSales] = useState([]);
  const [loading, setLoading] = useState(true);
  const [roleLoading, setRoleLoading] = useState(true);
  const [branchDetails, setBranchDetails] = useState({ name: 'Sucursal', logo_url: '', address: '', tel: '' });
  const [userRole, setUserRole] = useState(null);
  const [paymentMethods, setPaymentMethods] = useState([]);
  const [allowDelete, setAllowDelete] = useState(true);
  const [branchProducts, setBranchProducts] = useState([]);

  const [summaryData, setSummaryData] = useState({ total: 0 });
  const [page, setPage] = useState(0);
  const pageSize = 20;
  const [hasMore, setHasMore] = useState(true);

  const [selectedDate, setSelectedDate] = useState(getArgentinaDate());
  const [paymentFilter] = useState('all');

  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingSale, setEditingSale] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editForm, setEditForm] = useState({
    customer_name: '',
    payment_method: '',
    total: 0,
    items: []
  });
  const [newItemProductId, setNewItemProductId] = useState('');

  const isOwner = userRole === 'owner' || user?.profile?.role === 'owner';
  const canDeleteSales = isOwner || allowDelete;

  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - i);
    return d.toISOString().split('T')[0];
  });

  const fetchUserRole = useCallback(async () => {
    try {
      if (!online) {
        const cachedRole = localStorage.getItem("gestify_role");
        if (cachedRole) setUserRole(cachedRole);
        return;
      }
      const { data: { user: authUser } } = await supabase.auth.getUser();
      if (!authUser) {
        const cachedRole = localStorage.getItem("gestify_role");
        if (cachedRole) setUserRole(cachedRole);
        return;
      }
      const { data: profile, error } = await supabase.from("profiles").select("role").eq("id", authUser.id).single();
      if (error) throw error;
      const role = (profile?.role || "").trim().toLowerCase();
      if (role) {
        setUserRole(role);
        localStorage.setItem("gestify_role", role);
      }
    } catch {
      const cachedRole = localStorage.getItem("gestify_role");
      if (cachedRole) setUserRole(cachedRole);
    }
  }, [online]);

  const fetchBranchDetails = useCallback(async () => {
    try {
      if (online) {
        const { data, error } = await supabase
          .from("branches")
          .select("id, name, logo_url, address, tel, allow_sales_edit_delete")
          .eq("id", branchId)
          .single();
        if (error) throw error;
        if (data) {
          setBranchDetails({ name: data.name, logo_url: data.logo_url, address: data.address, tel: data.tel });
          setAllowDelete(data.allow_sales_edit_delete ?? true);
          await cacheBranches([data]);
        }
      } else {
        const cached = await getBranchById(branchId);
        if (cached) {
          setBranchDetails({ name: cached.name, logo_url: cached.logo_url, address: cached.address, tel: cached.tel });
          setAllowDelete(cached.allow_sales_edit_delete ?? true);
        }
      }
    } catch {
      const cached = await getBranchById(branchId);
      if (cached) setBranchDetails({ name: cached.name, logo_url: cached.logo_url, address: cached.address, tel: cached.tel });
    }
  }, [branchId, online]);

  const fetchPaymentMethods = useCallback(async () => {
    try {
      if (online) {
        const { data, error } = await supabase.from("payment_methods").select("*").eq("branch_id", branchId);
        if (error) throw error;
        const active = (data || []).filter(m => m.is_active);
        setPaymentMethods(active);
        await cachePaymentMethods(data || []);
      } else {
        const cached = await getPaymentMethodsByBranch(branchId);
        setPaymentMethods(cached || []);
      }
    } catch {
      const cached = await getPaymentMethodsByBranch(branchId);
      setPaymentMethods(cached || []);
    }
  }, [branchId, online]);

  const fetchBranchProducts = useCallback(async () => {
    if (!branchId || !online) return;
    try {
      const { data, error } = await supabase
        .from("products")
        .select("id, name, price, cost, stock")
        .eq("branch_id", branchId)
        .order("name", { ascending: true });
      if (!error && Array.isArray(data)) {
        setBranchProducts(data);
      }
    } catch {
      // ignore
    }
  }, [branchId, online]);

  useEffect(() => {
    const initializePage = async () => {
      setRoleLoading(true);
      await fetchUserRole();
      await fetchBranchDetails();
      await fetchPaymentMethods();
      await fetchBranchProducts();

      if (!online && !localStorage.getItem("gestify_role")) {
        setUserRole("pos");
      }
      setRoleLoading(false);
    };
    if (branchId) initializePage();
  }, [branchId, online, fetchUserRole, fetchBranchDetails, fetchPaymentMethods, fetchBranchProducts]);

  const fetchSales = useCallback(async () => {
    if (!branchId || roleLoading) return;
    setLoading(true);

    try {
      const locals = await getLocalSalesForBranch(branchId);

      if (!online) {
        let filtered = locals.filter(s => (s.created_at || "").startsWith(selectedDate));
        if (paymentFilter !== "all") {
          filtered = filtered.filter(s => s.payment_method === paymentFilter);
        }

        const start = page * pageSize;
        const end = start + pageSize;
        const pageRows = filtered.sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(start, end);

        setSales(pageRows);
        setHasMore(filtered.length > end);
        setSummaryData({ total: filtered.reduce((acc, s) => acc + Number(s.total || 0), 0) });
        return;
      }

      let query = supabase
        .from("sales")
        .select(`*, sale_items ( * )`)
        .eq("branch_id", branchId)
        .gte("created_at", `${selectedDate}T00:00:00-03:00`)
        .lte("created_at", `${selectedDate}T23:59:59-03:00`)
        .order("created_at", { ascending: false })
        .range(page * pageSize, (page + 1) * pageSize - 1);

      let totalQuery = supabase.from("sales")
        .select("total, payment_method")
        .eq("branch_id", branchId)
        .gte("created_at", `${selectedDate}T00:00:00-03:00`)
        .lte("created_at", `${selectedDate}T23:59:59-03:00`);

      if (paymentFilter !== "all") {
        query = query.eq("payment_method", paymentFilter);
        totalQuery = totalQuery.eq("payment_method", paymentFilter);
      }

      const [salesRes, totalsRes] = await Promise.all([query, totalQuery]);
      const remoteSales = salesRes.data || [];

      const productIds = new Set();
      for (const s of remoteSales) {
        for (const it of s.sale_items || []) {
          if (it.product_id && !it.is_custom) productIds.add(it.product_id);
        }
      }

      let productCostMap = {};
      if (productIds.size > 0) {
        const { data: prods } = await supabase
          .from("products")
          .select("id, cost")
          .in("id", Array.from(productIds));
        if (Array.isArray(prods)) {
          productCostMap = prods.reduce((acc, p) => {
            acc[p.id] = Number(p.cost) || 0;
            return acc;
          }, {});
        }
      }

      const hydratedRemoteSales = remoteSales.map(s => ({
        ...s,
        sale_items: (s.sale_items || []).map(it => ({
          ...it,
          _resolvedUnitCost: getItemUnitCost(it, productCostMap)
        }))
      }));

      const relevantLocals = locals.filter(s => (s.created_at || "").startsWith(selectedDate));
      const merged = mergeSales(hydratedRemoteSales, relevantLocals);

      setSales(merged);
      setHasMore(remoteSales.length === pageSize);

      const remoteTotal = (totalsRes.data || []).reduce((acc, s) => acc + Number(s.total), 0);
      const localTotal = relevantLocals.reduce((acc, s) => acc + Number(s.total || 0), 0);
      setSummaryData({ total: remoteTotal + localTotal });
    } catch {
      toast({ title: "Error cargando historial", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [branchId, roleLoading, page, selectedDate, paymentFilter, online]);

  useEffect(() => { fetchSales(); }, [fetchSales]);

  const handleDateChange = (date) => {
    setSelectedDate(date);
    setPage(0);
  };

  const handleDelete = async (sale) => {
    if (!online || sale.__local) {
      toast({ title: "No disponible", description: "No se puede eliminar ventas locales o sin conexión.", variant: "destructive" });
      return;
    }
    if (!window.confirm("¿Estás seguro? Se restaurará el stock.")) return;
    try {
      for (const item of sale.sale_items || []) {
        if (item.product_id && !item.is_custom) {
          const { data: cp } = await supabase.from('products').select('stock').eq('id', item.product_id).single();
          if (cp) await supabase.from('products').update({ stock: cp.stock + item.quantity }).eq('id', item.product_id);
        }
      }
      await supabase.from('sales').delete().eq('id', sale.id);
      toast({ title: "Venta eliminada" });
      fetchSales();
    } catch {
      toast({ title: "Error al eliminar", variant: "destructive" });
    }
  };

  const computeSuggestedTotal = (itemsList, methodName) => {
    const subtotal = (itemsList || []).reduce(
      (acc, it) => acc + (Number(it.unit_price) || 0) * (Number(it.quantity) || 0),
      0
    );
    const method = paymentMethods.find(m => m.name === methodName);
    const discount = Number(method?.discount_percentage || 0);
    return Math.round(subtotal - (subtotal * discount) / 100);
  };

  const openEditModal = (sale) => {
    if (!isOwner) return;
    const rawItems = sale.sale_items || sale.items || [];
    const mappedItems = rawItems.map((it, idx) => ({
      _key: it.id || `${sale.id}-item-${idx}`,
      id: it.id || null,
      product_id: it.product_id || null,
      product_name: it.product_name || it.name || "Ítem",
      quantity: Number(it.quantity) || 1,
      unit_price: Number(it.unit_price ?? it.price ?? 0),
      cost: Number.isFinite(Number(it._resolvedUnitCost))
        ? Number(it._resolvedUnitCost)
        : getItemUnitCost(it),
      is_custom: Boolean(it.is_custom || !it.product_id)
    }));

    setEditingSale(sale);
    setNewItemProductId('');
    setEditForm({
      customer_name: sale.customer_name || 'Cliente General',
      payment_method: sale.payment_method || (paymentMethods[0]?.name || ''),
      total: Number(sale.total) || 0,
      items: mappedItems
    });
    setIsEditDialogOpen(true);
  };

  const handleEditItemChange = (index, field, value) => {
    setEditForm(prev => {
      const nextItems = prev.items.map((it, idx) =>
        idx === index ? { ...it, [field]: value } : it
      );
      return {
        ...prev,
        items: nextItems,
        total: computeSuggestedTotal(nextItems, prev.payment_method)
      };
    });
  };

  const handleRemoveEditItem = (index) => {
    setEditForm(prev => {
      const nextItems = prev.items.filter((_, idx) => idx !== index);
      return {
        ...prev,
        items: nextItems,
        total: computeSuggestedTotal(nextItems, prev.payment_method)
      };
    });
  };

  const handleAddProductToEdit = () => {
    if (!newItemProductId) return;
    const prod = branchProducts.find(p => String(p.id) === String(newItemProductId));
    if (!prod) return;

    setEditForm(prev => {
      const nextItems = [
        ...prev.items,
        {
          _key: `new-${Date.now()}-${Math.random()}`,
          id: null,
          product_id: prod.id,
          product_name: prod.name,
          quantity: 1,
          unit_price: Number(prod.price) || 0,
          cost: Number(prod.cost) || 0,
          is_custom: false
        }
      ];
      return {
        ...prev,
        items: nextItems,
        total: computeSuggestedTotal(nextItems, prev.payment_method)
      };
    });
    setNewItemProductId('');
  };

  const handlePaymentMethodChangeInEdit = (methodName) => {
    setEditForm(prev => ({
      ...prev,
      payment_method: methodName,
      total: computeSuggestedTotal(prev.items, methodName)
    }));
  };

  const handleUpdate = async () => {
    if (!isOwner || !online || editingSale?.__local) {
      toast({ title: "No disponible", description: "Solo el dueño con conexión puede editar ventas.", variant: "destructive" });
      return;
    }
    if (!editForm.items || editForm.items.length === 0) {
      toast({ title: "La venta debe tener al menos un ítem", variant: "destructive" });
      return;
    }

    setSavingEdit(true);
    try {
      const originalItems = editingSale.sale_items || editingSale.items || [];
      const sanitizedItems = editForm.items.map(it => ({
        product_id: it.is_custom ? null : it.product_id,
        product_name: (it.product_name || "Ítem").trim(),
        quantity: Math.max(1, Number(it.quantity) || 1),
        unit_price: Math.max(0, Number(it.unit_price) || 0),
        cost: Math.max(0, Number(it.cost) || 0),
        is_custom: Boolean(it.is_custom || !it.product_id)
      }));

      // 1. Calcular diferencia de stock por product_id (solo ítems no personalizados)
      const stockDeltaByProduct = {};
      for (const orig of originalItems) {
        if (orig.product_id && !orig.is_custom) {
          stockDeltaByProduct[orig.product_id] = (stockDeltaByProduct[orig.product_id] || 0) + (Number(orig.quantity) || 0);
        }
      }
      for (const curr of sanitizedItems) {
        if (curr.product_id && !curr.is_custom) {
          stockDeltaByProduct[curr.product_id] = (stockDeltaByProduct[curr.product_id] || 0) - (Number(curr.quantity) || 0);
        }
      }

      for (const [prodId, delta] of Object.entries(stockDeltaByProduct)) {
        if (delta !== 0) {
          const { data: cp } = await supabase.from('products').select('stock').eq('id', prodId).single();
          if (cp) {
            const nextStock = Math.max(0, (Number(cp.stock) || 0) + delta);
            await supabase.from('products').update({ stock: nextStock }).eq('id', prodId);
          }
        }
      }

      // 2. Actualizar cabecera de la venta
      const { error: saleErr } = await supabase
        .from('sales')
        .update({
          customer_name: (editForm.customer_name || 'Cliente General').trim(),
          payment_method: editForm.payment_method,
          total: Number(editForm.total) || 0
        })
        .eq('id', editingSale.id);
      if (saleErr) throw saleErr;

      // 3. Reemplazar sale_items de forma limpia
      const { error: delItemsErr } = await supabase
        .from('sale_items')
        .delete()
        .eq('sale_id', editingSale.id);
      if (delItemsErr) throw delItemsErr;

      const itemsToInsert = sanitizedItems.map(it => ({
        sale_id: editingSale.id,
        product_id: it.product_id,
        product_name: it.product_name,
        quantity: it.quantity,
        unit_price: it.unit_price,
        cost: it.cost,
        is_custom: it.is_custom
      }));

      const { error: insItemsErr } = await supabase
        .from('sale_items')
        .insert(itemsToInsert);
      if (insItemsErr) throw insItemsErr;

      toast({ title: "Venta actualizada con éxito" });
      setIsEditDialogOpen(false);
      setEditingSale(null);
      await fetchSales();
      await fetchBranchProducts();
    } catch (error) {
      toast({ title: "Error al actualizar", description: error?.message || "", variant: "destructive" });
    } finally {
      setSavingEdit(false);
    }
  };

  const generateSalePDF = (sale) => {
    const element = document.createElement('div');
    const items = sale.sale_items || sale.items || [];
    element.innerHTML = `
      <div style="font-family: Arial, sans-serif; padding: 40px; color: #333; background: white; width: 750px; margin: 0 auto;">
        <div style="text-align: center; margin-bottom: 40px;">
          ${branchDetails.logo_url ? `<img src="${branchDetails.logo_url}" style="max-height: 120px; display: block; margin: 0 auto 15px auto;" />` : ''}
          <h1 style="font-size: 32px; font-weight: 900; margin: 0; text-transform: uppercase;">${branchDetails.name}</h1>
          <p style="font-size: 14px; color: #666; letter-spacing: 2px; margin-top: 10px; font-weight: bold;">COMPROBANTE DE VENTA</p>
        </div>
        <div style="display: flex; justify-content: space-between; margin-bottom: 30px; font-size: 14px; border-bottom: 2px solid #f0f0f0; padding-bottom: 25px;">
          <div>
            <p style="margin: 5px 0;"><strong>CLIENTE:</strong> ${sale.customer_name || 'Cliente General'}</p>
            <p style="margin: 5px 0;"><strong>FECHA:</strong> ${formatDateTime(sale.created_at).split(',')[0]}</p>
          </div>
          <div style="text-align: right;">
            <p style="margin: 5px 0;"><strong>DIRECCIÓN:</strong> ${branchDetails.address || 'No disponible'}</p>
            <p style="margin: 5px 0;"><strong>WHATSAPP:</strong> ${branchDetails.tel || 'No disponible'}</p>
          </div>
        </div>
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 40px;">
          <thead>
            <tr>
              <th style="text-align: left; padding: 10px 0; border-bottom: 2px solid #e2e8f0; font-size: 12px; color: #888; text-transform: uppercase;">DESCRIPCIÓN</th>
              <th style="text-align: center; padding: 10px 0; border-bottom: 2px solid #e2e8f0; font-size: 12px; color: #888; text-transform: uppercase;">CANT.</th>
              <th style="text-align: right; padding: 10px 0; border-bottom: 2px solid #e2e8f0; font-size: 12px; color: #888; text-transform: uppercase;">P. UNITARIO</th>
              <th style="text-align: right; padding: 10px 0; border-bottom: 2px solid #e2e8f0; font-size: 12px; color: #888; text-transform: uppercase;">SUBTOTAL</th>
            </tr>
          </thead>
          <tbody>
            ${items.map(p => `
              <tr>
                <td style="padding: 15px 0; border-bottom: 1px solid #f1f5f9; font-size: 14px;">${p.product_name || p.name}</td>
                <td style="padding: 15px 0; border-bottom: 1px solid #f1f5f9; font-size: 14px; text-align: center;">${p.quantity}</td>
                <td style="padding: 15px 0; border-bottom: 1px solid #f1f5f9; font-size: 14px; text-align: right;">$${Number(p.unit_price || p.price).toLocaleString('es-AR')}</td>
                <td style="padding: 15px 0; border-bottom: 1px solid #f1f5f9; font-size: 14px; text-align: right; font-weight: bold;">$${((p.unit_price || p.price) * p.quantity).toLocaleString('es-AR')}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        <div style="display: flex; flex-direction: column; align-items: flex-end; gap: 10px; margin-top: 20px;">
          <div style="width: 250px; border-top: 4px solid #000; margin-top: 15px; padding-top: 15px; display: flex; justify-content: space-between; font-size: 20px; font-weight: 900; color: #000;">
            <span style="text-transform: uppercase;">TOTAL:</span> <span>$${Number(sale.total).toLocaleString('es-AR')}</span>
          </div>
        </div>
      </div>
    `;
    const opt = { margin: 0, filename: `Venta_${sale.id}.pdf`, image: { type: 'jpeg', quality: 0.98 }, html2canvas: { scale: 2, useCORS: true }, jsPDF: { unit: 'in', format: 'A4', orientation: 'portrait' } };
    const pdfWindow = window.open("", "_blank");
    window.html2pdf().from(element).set(opt).toPdf().get('pdf').then((pdf) => {
      const blob = pdf.output('blob');
      const fileURL = URL.createObjectURL(blob);
      if (pdfWindow) pdfWindow.location.href = fileURL;
      else window.open(fileURL, '_blank');
    });
  };

  if (roleLoading) return <div className="flex flex-col items-center justify-center h-64 gap-3 text-gray-500"><Loader2 className="w-8 h-8 animate-spin text-indigo-600" /><p>Verificando permisos.</p></div>;

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">

      {/* Header y Resumen */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-gray-900 flex items-center gap-3">
            Historial de Ventas
            {!online && <CloudOff className="w-6 h-6 text-amber-500" />}
          </h1>
          <p className="text-sm text-gray-500 font-medium">Sucursal: {branchDetails.name}</p>
        </div>

        {isOwner && (
          <div className="bg-white border border-gray-200 rounded-xl px-4 py-3 shadow-sm flex items-center gap-3 shrink-0">
            <Wallet className="w-5 h-5 text-indigo-600" />
            <div>
              <div className="text-xs text-gray-500 font-bold uppercase tracking-wider">Total</div>
              <div className="text-lg font-black text-gray-900">{formatCurrency(summaryData.total)}</div>
            </div>
          </div>
        )}
      </div>

      {/* Selector de últimos 7 días */}
      <div className="bg-white p-2 rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="flex items-center gap-2 mb-2 px-2 pt-1">
          <CalendarDays className="w-4 h-4 text-indigo-600" />
          <span className="text-[10px] font-black uppercase text-gray-400 tracking-widest">Seleccionar Día</span>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-2 px-1 scrollbar-hide">
          {last7Days.map((dateStr) => {
            const isSelected = selectedDate === dateStr;
            const dateObj = new Date(dateStr + "T12:00:00");
            const dayName = dateObj.toLocaleDateString('es-AR', { weekday: 'short' });
            const dayNum = dateObj.toLocaleDateString('es-AR', { day: '2-digit' });
            const monthName = dateObj.toLocaleDateString('es-AR', { month: 'short' });

            return (
              <button
                key={dateStr}
                onClick={() => handleDateChange(dateStr)}
                className={`flex flex-col items-center justify-center min-w-[70px] py-3 rounded-xl border-2 transition-all ${
                  isSelected
                    ? 'bg-indigo-600 border-indigo-600 text-white shadow-md scale-105 z-10'
                    : 'bg-gray-50 border-transparent text-gray-500 hover:bg-white hover:border-indigo-100'
                }`}
              >
                <span className={`text-[10px] font-bold uppercase ${isSelected ? 'text-indigo-100' : 'text-gray-400'}`}>
                  {dateStr === getArgentinaDate() ? 'Hoy' : dayName}
                </span>
                <span className="text-lg font-black leading-tight">{dayNum}</span>
                <span className={`text-[10px] font-bold ${isSelected ? 'text-indigo-100' : 'text-gray-400'}`}>{monthName}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tabla de Historial */}
      <div className="bg-white rounded-2xl shadow-md border border-gray-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-gray-100 border-b-2 border-gray-200 text-gray-700">
              <tr>
                <th className="px-6 py-5 text-xs font-black uppercase tracking-widest">Hora</th>
                <th className="px-6 py-5 text-xs font-black uppercase tracking-widest">Cliente</th>
                <th className="px-6 py-5 text-xs font-black uppercase tracking-widest">Detalle</th>
                <th className="px-6 py-5 text-xs font-black uppercase tracking-widest">Método</th>
                <th className="px-6 py-5 text-right text-xs font-black uppercase tracking-widest">Total</th>
                <th className="px-6 py-5 text-center text-xs font-black uppercase tracking-widest">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {loading ? (
                <tr><td colSpan="6" className="text-center p-10 text-lg text-gray-400 font-medium">Cargando ventas...</td></tr>
              ) : sales.length === 0 ? (
                <tr><td colSpan="6" className="text-center p-12 text-gray-500 text-lg">No hay ventas registradas este día.</td></tr>
              ) : sales.map((sale) => {
                const canEditThis = isOwner && online && !sale.__local;
                const canDeleteThis = canDeleteSales && online && !sale.__local;
                const items = sale.sale_items || sale.items || [];

                return (
                  <tr key={sale.id} className="hover:bg-indigo-50/40 transition-colors">
                    <td className="px-6 py-6 whitespace-nowrap align-top">
                      <div className="text-base font-bold text-gray-900">{formatDateTime(sale.created_at).split(',')[1]}</div>
                    </td>
                    <td className="px-6 py-6 text-base font-bold text-gray-900 align-top">
                      {sale.customer_name || "Cliente General"}
                      {sale.__local && (
                        <span className="ml-2 px-2 py-1 rounded-lg text-[10px] font-black uppercase bg-amber-50 text-amber-700 border border-amber-100">
                          Pendiente
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-6 align-top">
                      <div className="flex flex-col gap-2">
                        {items.map((item, idx) => {
                          const qty = Number(item.quantity) || 0;
                          const unitCost = Number.isFinite(Number(item._resolvedUnitCost))
                            ? Number(item._resolvedUnitCost)
                            : getItemUnitCost(item);
                          const lineCost = unitCost * qty;

                          return (
                            <div key={item.id || idx} className="text-sm text-gray-800 font-bold max-w-[350px] flex flex-col gap-0.5">
                              <span className="flex items-start gap-2">
                                <span className="text-indigo-600 font-black min-w-[25px]">{qty}x</span>
                                <span className="flex-1">{item.product_name || item.name}</span>
                                <span className="text-gray-400 font-semibold text-xs whitespace-nowrap">
                                  ({formatCurrency(item.unit_price ?? item.price)})
                                </span>
                              </span>
                              {isOwner && (
                                <span className="text-[11px] text-amber-700 font-semibold pl-[33px]">
                                  Costo: {formatCurrency(lineCost)} {qty > 1 ? `(${formatCurrency(unitCost)} c/u)` : ''}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </td>
                    <td className="px-6 py-6 align-top">
                      <span className="px-3 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-100 shadow-sm">
                        {sale.payment_method}
                      </span>
                    </td>
                    <td className="px-6 py-6 text-right text-xl font-black text-gray-900 tracking-tighter align-top">
                      {formatCurrency(sale.total)}
                    </td>
                    <td className="px-6 py-6 align-top">
                      <div className="flex items-center justify-center gap-2">
                        <Button variant="outline" size="icon" className="h-10 w-10 rounded-xl border-gray-200 hover:bg-green-50" onClick={() => generateSalePDF(sale)}>
                          <FileText className="w-5 h-5 text-green-600" />
                        </Button>
                        {canEditThis && (
                          <Button variant="outline" size="icon" className="h-10 w-10 rounded-xl border-gray-200 hover:bg-indigo-50" onClick={() => openEditModal(sale)}>
                            <Edit className="w-5 h-5 text-indigo-600" />
                          </Button>
                        )}
                        {canDeleteThis && (
                          <Button variant="outline" size="icon" className="h-10 w-10 rounded-xl border-gray-200 hover:bg-red-50" onClick={() => handleDelete(sale)}>
                            <Trash2 className="w-5 h-5 text-red-500" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <Button variant="outline" className="rounded-xl" disabled={page === 0} onClick={() => setPage(p => Math.max(0, p - 1))}>
          <ChevronLeft className="w-4 h-4 mr-2" /> Anterior
        </Button>
        <div className="text-sm text-gray-500 font-bold">Página {page + 1}</div>
        <Button variant="outline" className="rounded-xl" disabled={!hasMore} onClick={() => setPage(p => p + 1)}>
          Siguiente <ChevronRight className="w-4 h-4 ml-2" />
        </Button>
      </div>

      {/* Modal Completo de Edición (Solo Owner) */}
      <Dialog open={isEditDialogOpen && isOwner} onOpenChange={setIsEditDialogOpen}>
        <DialogContent className="sm:max-w-2xl bg-white max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-xl font-black">Editar venta</DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase block mb-1">Cliente</label>
                <Input
                  className="text-sm"
                  value={editForm.customer_name}
                  onChange={e => setEditForm({ ...editForm, customer_name: e.target.value })}
                />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase block mb-1">Método de pago</label>
                <select
                  className="w-full border p-2 rounded-md text-sm bg-white h-10"
                  value={editForm.payment_method}
                  onChange={e => handlePaymentMethodChangeInEdit(e.target.value)}
                >
                  {paymentMethods.map((m, idx) => (
                    <option key={m.id || idx} value={m.name}>{m.name}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Agregar producto de catálogo */}
            {branchProducts.length > 0 && (
              <div className="p-3 rounded-xl bg-gray-50 border border-gray-200 flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                <select
                  className="flex-1 border p-2 rounded-md text-sm bg-white h-9"
                  value={newItemProductId}
                  onChange={e => setNewItemProductId(e.target.value)}
                >
                  <option value="">Agregar producto a la venta...</option>
                  {branchProducts.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {formatCurrency(p.price)} (Stock: {p.stock})
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  size="sm"
                  className="h-9 bg-indigo-600 hover:bg-indigo-700 text-white font-bold shrink-0"
                  onClick={handleAddProductToEdit}
                  disabled={!newItemProductId}
                >
                  <Plus className="w-4 h-4 mr-1" /> Agregar
                </Button>
              </div>
            )}

            {/* Lista editable de ítems */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-gray-500 uppercase">Productos / Ítems de la venta</label>
                <span className="text-[11px] text-gray-400 font-semibold">{editForm.items.length} ítem(s)</span>
              </div>

              <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                {editForm.items.map((item, idx) => (
                  <div
                    key={item._key}
                    className="p-3 rounded-xl border border-gray-200 bg-gray-50/60 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Input
                        className="h-8 text-xs font-bold bg-white flex-1"
                        value={item.product_name}
                        onChange={e => handleEditItemChange(idx, 'product_name', e.target.value)}
                      />
                      {item.is_custom && (
                        <span className="text-[9px] bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded font-black uppercase shrink-0">
                          Custom
                        </span>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-red-500 hover:bg-red-50 shrink-0"
                        onClick={() => handleRemoveEditItem(idx)}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="text-[10px] font-bold text-indigo-600 uppercase block mb-0.5">Cantidad</label>
                        <Input
                          type="number"
                          min="1"
                          className="h-8 text-xs font-bold bg-white"
                          value={item.quantity}
                          onFocus={e => e.target.select()}
                          onChange={e => handleEditItemChange(idx, 'quantity', Math.max(1, parseInt(e.target.value, 10) || 1))}
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-amber-700 uppercase block mb-0.5">Costo Unit.</label>
                        <Input
                          type="text"
                          inputMode="numeric"
                          className="h-8 text-xs font-bold bg-white text-amber-800"
                          value={formatNumberWithDots(item.cost)}
                          onFocus={e => e.target.select()}
                          onChange={e => handleEditItemChange(idx, 'cost', parseNumberFromDots(e.target.value))}
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-emerald-700 uppercase block mb-0.5">Precio Unit.</label>
                        <Input
                          type="text"
                          inputMode="numeric"
                          className="h-8 text-xs font-bold bg-white text-emerald-800"
                          value={formatNumberWithDots(item.unit_price)}
                          onFocus={e => e.target.select()}
                          onChange={e => handleEditItemChange(idx, 'unit_price', parseNumberFromDots(e.target.value))}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Total de la venta */}
            <div className="pt-2 border-t border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <label className="text-xs font-bold text-gray-500 uppercase block">Total de la venta</label>
                <span className="text-[11px] text-gray-400">Calculado con ítems y método de pago (editable)</span>
              </div>
              <div className="w-full sm:w-44">
                <Input
                  type="text"
                  inputMode="numeric"
                  className="h-10 text-base font-black text-right text-indigo-700 bg-indigo-50/40 border-indigo-200"
                  value={formatNumberWithDots(editForm.total)}
                  onFocus={e => e.target.select()}
                  onChange={e => setEditForm(prev => ({ ...prev, total: parseNumberFromDots(e.target.value) }))}
                />
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setIsEditDialogOpen(false)} disabled={savingEdit}>
              Cancelar
            </Button>
            <Button onClick={handleUpdate} disabled={savingEdit} className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold">
              {savingEdit ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
              Guardar cambios
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
};

export default SalesHistoryPage;