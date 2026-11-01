import React, { useState, useEffect, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { 
  Plus, Edit, CreditCard, ToggleLeft, 
  ToggleRight, ShieldCheck, Loader2, Image as ImageIcon, Users, Percent, Tag, Calendar, DollarSign, Wallet, Save
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { supabase } from '@/lib/customSupabaseClient';
import { toast } from '@/components/ui/use-toast';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";

const MONTHS = [
  { value: '01', label: 'Enero' },
  { value: '02', label: 'Febrero' },
  { value: '03', label: 'Marzo' },
  { value: '04', label: 'Abril' },
  { value: '05', label: 'Mayo' },
  { value: '06', label: 'Junio' },
  { value: '07', label: 'Julio' },
  { value: '08', label: 'Agosto' },
  { value: '09', label: 'Septiembre' },
  { value: '10', label: 'Octubre' },
  { value: '11', label: 'Noviembre' },
  { value: '12', label: 'Diciembre' },
];

const ConfigurationPage = () => {
  const { branchId } = useParams();
  const fileInputRef = useRef(null);
  const [paymentMethods, setPaymentMethods] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [branchData, setBranchData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingMethod, setEditingMethod] = useState(null);
  const [formData, setFormData] = useState({ 
    name: '', 
    discount_percentage: 0, 
    installments: [], 
    is_active: true 
  });

  const [isEmpDialogOpen, setIsEmpDialogOpen] = useState(false);
  const [empName, setEmpName] = useState('');

  // Initial Cash State
  const getCurrentMonthString = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    return `${year}-${month}`;
  };

  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthString());
  const [initialCashData, setInitialCashData] = useState({});
  const [loadingCash, setLoadingCash] = useState(false);
  const [savingCash, setSavingCash] = useState(false);

  // Helper functions for thousand formatting (.)
  const formatNumber = (value) => {
    if (value === null || value === undefined || value === '') return '';
    const cleanValue = String(value).replace(/\D/g, '');
    if (!cleanValue) return '';
    return Number(cleanValue).toLocaleString('es-AR');
  };

  const parseNumber = (value) => {
    if (!value) return '';
    return value.toString().replace(/\./g, '');
  };

  useEffect(() => {
    if (branchId) {
      fetchConfig();
      fetchPaymentMethods();
      fetchEmployees();
    }
  }, [branchId]);

  useEffect(() => {
    if (branchId && selectedMonth) {
      fetchInitialCash(branchId, selectedMonth);
    }
  }, [branchId, selectedMonth, paymentMethods]);

  const fetchConfig = async () => {
    const { data } = await supabase.from('branches').select('*').eq('id', branchId).single();
    if (data) setBranchData(data);
  };

  const fetchPaymentMethods = async () => {
    const { data } = await supabase.from('payment_methods').select('*').eq('branch_id', branchId).order('created_at', { ascending: true });
    setPaymentMethods(data || []);
    setLoading(false);
  };

  const fetchEmployees = async () => {
    const { data } = await supabase.from('employees').select('*').eq('branch_id', branchId).eq('is_active', true);
    setEmployees(data || []);
  };

  const fetchInitialCash = async (bId, month) => {
    setLoadingCash(true);
    try {
      const { data, error } = await supabase
        .from('branch_initial_cash')
        .select('*')
        .eq('branch_id', bId)
        .eq('month', month);

      if (error) throw error;

      const cashMap = {};
      paymentMethods.forEach(m => {
        cashMap[m.name] = '';
      });

      if (data) {
        data.forEach(item => {
          cashMap[item.payment_method] = item.initial_amount;
        });
      }

      setInitialCashData(cashMap);
    } catch (error) {
      console.error("Error fetching initial cash:", error);
    } finally {
      setLoadingCash(false);
    }
  };

  const handleCashChange = (methodName, value) => {
    setInitialCashData(prev => ({
      ...prev,
      [methodName]: value
    }));
  };

  const handleSaveInitialCash = async (e) => {
    e.preventDefault();
    if (!branchId || !selectedMonth) return;

    setSavingCash(true);
    try {
      const upsertPayloads = paymentMethods.map(method => ({
        branch_id: branchId,
        month: selectedMonth,
        payment_method: method.name,
        initial_amount: parseFloat(parseNumber(initialCashData[method.name])) || 0,
        updated_at: new Date().toISOString()
      }));

      for (const payload of upsertPayloads) {
        const { error } = await supabase
          .from('branch_initial_cash')
          .upsert(payload, { onConflict: 'branch_id,month,payment_method' });

        if (error) throw error;
      }

      toast({
        title: "Caja Inicial Guardada",
        description: `Se actualizaron los saldos iniciales para ${selectedMonth}.`,
      });
    } catch (error) {
      console.error("Error saving initial cash:", error);
      toast({ title: "Error", description: error.message, variant: "destructive" });
    } finally {
      setSavingCash(false);
    }
  };

  const handleLogoUpload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      setUploadingLogo(true);
      const fileExt = file.name.split('.').pop();
      const fileName = `${branchId}-${Math.random()}.${fileExt}`;
      const filePath = `logos/${fileName}`;
      await supabase.storage.from('branch-assets').upload(filePath, file);
      const { data: { publicUrl } } = supabase.storage.from('branch-assets').getPublicUrl(filePath);
      await supabase.from('branches').update({ logo_url: publicUrl }).eq('id', branchId);
      setBranchData({ ...branchData, logo_url: publicUrl });
      toast({ title: "Logo actualizado" });
    } catch (error) { toast({ title: "Error al subir logo", variant: "destructive" }); }
    finally { setUploadingLogo(false); }
  };

  const togglePermission = async (field) => {
    const newValue = !branchData[field];
    try {
      const { error } = await supabase.from('branches').update({ [field]: newValue }).eq('id', branchId);
      if (error) throw error;
      setBranchData({ ...branchData, [field]: newValue });
      window.dispatchEvent(new CustomEvent('branch-config-updated', { detail: { field, value: newValue } }));
      toast({ title: "Configuración actualizada" });
    } catch (err) { toast({ title: "Error al actualizar", variant: "destructive" }); }
  };

  const addInstallmentRow = () => {
    setFormData({
      ...formData,
      installments: [...(formData.installments || []), { quantity: 1, adjustment: 0 }]
    });
  };

  const updateInstallment = (index, field, value) => {
    const newInstallments = [...formData.installments];
    newInstallments[index][field] = field === 'quantity' ? parseInt(value) : parseFloat(value);
    setFormData({ ...formData, installments: newInstallments });
  };

  const handleSavePaymentMethod = async () => {
    const payload = {
      name: formData.name,
      discount_percentage: formData.discount_percentage,
      installments: formData.installments || [],
      branch_id: branchId,
      is_active: formData.is_active
    };

    if (editingMethod) {
      await supabase.from('payment_methods').update(payload).eq('id', editingMethod.id);
    } else {
      await supabase.from('payment_methods').insert([payload]);
    }
    setIsDialogOpen(false);
    fetchPaymentMethods();
    toast({ title: "Método de pago guardado" });
  };

  const openMethodDialog = (method = null) => {
    if (method) {
      setEditingMethod(method);
      setFormData({ 
        name: method.name, 
        discount_percentage: method.discount_percentage || 0,
        installments: method.installments || [], 
        is_active: method.is_active 
      });
    } else {
      setEditingMethod(null);
      setFormData({ name: '', discount_percentage: 0, installments: [], is_active: true });
    }
    setIsDialogOpen(true);
  };

  const handleAddEmployee = async () => {
    if (employees.length >= 3) {
      toast({ title: "Límite alcanzado", variant: "destructive" });
      return;
    }
    const { error } = await supabase.from('employees').insert([{ name: empName, branch_id: branchId }]);
    if (!error) {
      setEmpName('');
      setIsEmpDialogOpen(false);
      fetchEmployees();
      toast({ title: "Empleado añadido" });
    }
  };

  if (loading && !branchData) return <div className="h-96 flex items-center justify-center"><Loader2 className="animate-spin text-indigo-600" /></div>;

  // Desglosar selectedMonth (YYYY-MM) para los selects personalizados
  const [currentYear, currentMonthNum] = selectedMonth.split('-');

  const handleYearChange = (newYear) => {
    setSelectedMonth(`${newYear}-${currentMonthNum}`);
  };

  const handleMonthChange = (newMonth) => {
    setSelectedMonth(`${currentYear}-${newMonth}`);
  };

  // Años disponibles (desde 3 años atrás hasta 2 años adelante)
  const currentActualYear = new Date().getFullYear();
  const yearsList = [currentActualYear - 2, currentActualYear - 1, currentActualYear, currentActualYear + 1, currentActualYear + 2];

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-6 max-w-5xl mx-auto pb-10 px-4">
      <h1 className="text-2xl font-bold text-gray-900">Configuración de Sucursal</h1>

      {/* Identidad */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
        <div className="flex flex-col md:flex-row items-center gap-8">
          <div className="w-32 h-32 rounded-2xl border-2 border-dashed flex items-center justify-center overflow-hidden bg-gray-50">
            {branchData?.logo_url ? <img src={branchData.logo_url} className="w-full h-full object-contain" /> : <ImageIcon className="w-10 h-10 text-gray-300" />}
          </div>
          <div className="space-y-3">
            <h3 className="font-bold text-gray-900">Logo de la Sucursal</h3>
            <input type="file" ref={fileInputRef} className="hidden" onChange={handleLogoUpload} />
            <Button onClick={() => fileInputRef.current?.click()} disabled={uploadingLogo}>Cambiar Logo</Button>
          </div>
        </div>
      </div>

      {/* Caja Inicial / Arqueo de Apertura por Mes */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <div className="p-4 border-b bg-gray-50/50 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="flex items-center gap-2">
            <Wallet className="w-5 h-5 text-indigo-600" />
            <div>
              <h2 className="font-bold text-gray-900">Caja Inicial (Apertura de Mes)</h2>
              <p className="text-xs text-gray-500">Dinero o saldo de arranque para cada método de pago este mes.</p>
            </div>
          </div>

          {/* Selectores Limpios de Mes y Año (Sin botón Borrar nativo) */}
          <div className="flex items-center gap-2 border rounded-md px-3 py-1.5 bg-white">
            <Calendar className="w-4 h-4 text-gray-400 shrink-0" />
            <select
              value={currentMonthNum}
              onChange={(e) => handleMonthChange(e.target.value)}
              className="text-sm outline-none bg-transparent cursor-pointer font-medium text-gray-700"
            >
              {MONTHS.map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
            <span className="text-gray-300">/</span>
            <select
              value={currentYear}
              onChange={(e) => handleYearChange(e.target.value)}
              className="text-sm outline-none bg-transparent cursor-pointer font-medium text-gray-700"
            >
              {yearsList.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="p-6">
          {loadingCash ? (
            <div className="text-center py-6 text-gray-400 flex items-center justify-center gap-2">
              <Loader2 className="animate-spin w-5 h-5 text-indigo-600" /> Cargando saldos iniciales...
            </div>
          ) : paymentMethods.length === 0 ? (
            <div className="text-center py-6 text-gray-400 text-sm">
              Primero debes agregar métodos de pago más abajo para configurar su caja inicial.
            </div>
          ) : (
            <form onSubmit={handleSaveInitialCash} className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {paymentMethods.map(method => (
                  <div key={method.id} className="p-4 border rounded-lg bg-gray-50/40 space-y-2">
                    <label className="text-sm font-medium text-gray-700 flex items-center justify-between">
                      <span className="truncate">{method.name}</span>
                      <DollarSign className="w-4 h-4 text-gray-400 shrink-0" />
                    </label>
                    <div className="relative">
                      <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400 text-sm">$</span>
                      <Input 
                        type="text"
                        className="pl-7 text-sm bg-white"
                        value={formatNumber(initialCashData[method.name])}
                        onChange={e => handleCashChange(method.name, parseNumber(e.target.value))}
                        placeholder="0"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-end">
                <Button type="submit" className="bg-indigo-600 hover:bg-indigo-700 text-white" disabled={savingCash}>
                  {savingCash ? <Loader2 className="animate-spin w-4 h-4 mr-2" /> : <Save className="w-4 h-4 mr-2" />}
                  Guardar Caja Inicial ({selectedMonth})
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Permisos */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <div className="p-4 border-b bg-gray-50/50 font-bold flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-indigo-600" /> Permisos y Funciones
        </div>
        <div className="p-6 space-y-4">
          {[
            { id: 'allow_stock_edit', label: 'Edición de Stock', desc: 'Permite modificar productos.' },
            { id: 'allow_cash_history', label: 'Historial de Cajas', desc: 'Ver cierres anteriores.' },
            { id: 'allow_sales_edit_delete', label: 'Modificar Ventas', desc: 'Editar/Borrar historial.' },
            { id: 'allow_jornadas', label: 'Activar Jornadas', desc: 'Habilita el control de asistencia.' }
          ].map(p => (
            <div key={p.id} className="flex items-center justify-between p-4 bg-gray-50 rounded-lg border border-gray-100">
              <div>
                <p className="font-bold text-sm text-gray-900">{p.label}</p>
                <p className="text-xs text-gray-500">{p.desc}</p>
              </div>
              <button type="button" onClick={() => togglePermission(p.id)}>
                {branchData?.[p.id] ? <ToggleRight className="w-10 h-10 text-green-600" /> : <ToggleLeft className="w-10 h-10 text-gray-300" />}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Gestión de Empleados */}
      {branchData?.allow_jornadas && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
          <div className="p-4 border-b bg-gray-50/50 flex justify-between items-center">
            <div className="flex items-center gap-2"><Users className="w-5 h-5 text-indigo-600" /><h2 className="font-bold text-gray-900">Empleados ({employees.length}/3)</h2></div>
            <Button size="sm" onClick={() => setIsEmpDialogOpen(true)} disabled={employees.length >= 3}>Añadir</Button>
          </div>
          <div className="p-4 space-y-2">
            {employees.length === 0 && <p className="text-sm text-gray-400 text-center py-4">No hay empleados registrados.</p>}
            {employees.map(emp => (
              <div key={emp.id} className="flex justify-between items-center p-3 border rounded-lg bg-gray-50/50">
                <span className="font-medium text-gray-700">{emp.name}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Métodos de Pago */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <div className="p-4 border-b bg-gray-50/50 flex justify-between items-center">
          <div className="flex items-center gap-2"><CreditCard className="w-5 h-5 text-indigo-600" /><h2 className="font-bold text-gray-900">Métodos de Pago</h2></div>
          <Button size="sm" onClick={() => openMethodDialog()}>Agregar</Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-500 font-medium">
              <tr>
                <th className="px-6 py-3 text-left">Nombre</th>
                <th className="px-6 py-3 text-left">Dcto. Global</th>
                <th className="px-6 py-3 text-left">Cuotas configuradas</th>
                <th className="px-6 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {paymentMethods.map(m => (
                <tr key={m.id} className="hover:bg-gray-50/50 transition-colors">
                  <td className="px-6 py-4 font-medium text-gray-900">{m.name}</td>
                  <td className="px-6 py-4 text-green-600 font-bold">{m.discount_percentage}%</td>
                  <td className="px-6 py-4">
                    <div className="flex flex-wrap gap-1">
                      {m.installments?.map((ins, idx) => (
                        <span key={idx} className="text-[10px] bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded border border-indigo-100">
                          {ins.quantity} c. ({ins.adjustment > 0 ? '+' : ''}{ins.adjustment}%)
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex justify-end gap-2">
                      <Button variant="ghost" size="icon" onClick={() => openMethodDialog(m)}><Edit className="w-4 h-4 text-gray-400" /></Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Dialog Nuevo Empleado */}
      <Dialog open={isEmpDialogOpen} onOpenChange={setIsEmpDialogOpen}>
        <DialogContent className="bg-white">
          <DialogHeader><DialogTitle>Nuevo Empleado</DialogTitle></DialogHeader>
          <div className="py-4 space-y-4">
            <div><label className="text-sm font-medium mb-1 block">Nombre Completo</label><Input value={empName} onChange={e => setEmpName(e.target.value)} placeholder="Ej: Juan Pérez" /></div>
          </div>
          <DialogFooter><Button onClick={handleAddEmployee} className="bg-indigo-600 text-white w-full">Añadir Empleado</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Método de Pago + CUOTAS */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="bg-white max-w-md">
          <DialogHeader><DialogTitle>{editingMethod ? 'Editar' : 'Nuevo'} Método de Pago</DialogTitle></DialogHeader>
          <div className="space-y-4 py-4">
            <div>
              <label className="text-xs font-bold text-gray-500 uppercase">Nombre del Método</label>
              <Input value={formData.name} onChange={(e) => setFormData({...formData, name: e.target.value})} placeholder="Efectivo, Visa, Transferencia..." />
            </div>

            {/* Descuento Global */}
            <div>
              <label className="text-xs font-bold text-gray-500 uppercase flex items-center gap-1">
                <Tag className="w-3 h-3" /> Descuento Global (%)
              </label>
              <Input 
                type="number" 
                value={formData.discount_percentage} 
                onChange={(e) => setFormData({...formData, discount_percentage: Number(e.target.value)})} 
                placeholder="0"
              />
            </div>
            
            <div className="space-y-3">
              <div className="flex justify-between items-center">
                <label className="text-xs font-bold text-gray-500 uppercase">Configuración de Cuotas</label>
                <Button type="button" size="sm" variant="outline" className="h-7 text-[10px]" onClick={addInstallmentRow}>
                  <Plus className="w-3 h-3 mr-1" /> Añadir Cuota
                </Button>
              </div>

              <div className="max-h-48 overflow-y-auto space-y-2 pr-2">
                {(formData.installments || []).map((ins, index) => (
                  <div key={index} className="flex items-center gap-2 bg-gray-50 p-2 rounded-lg border border-gray-100">
                    <div className="flex-1">
                      <p className="text-[10px] text-gray-400 font-bold mb-1">CUOTAS</p>
                      <Input 
                        type="number" 
                        value={ins.quantity} 
                        onChange={(e) => updateInstallment(index, 'quantity', e.target.value)} 
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="flex-1">
                      <p className="text-[10px] text-gray-400 font-bold mb-1">RECARGO/DCTO (%)</p>
                      <div className="relative">
                        <Percent className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-gray-400" />
                        <Input 
                          type="number" 
                          value={ins.adjustment} 
                          onChange={(e) => updateInstallment(index, 'adjustment', e.target.value)} 
                          className="h-8 text-xs pr-6"
                        />
                      </div>
                    </div>
                  </div>
                ))}
                {(!formData.installments || formData.installments.length === 0) && (
                  <p className="text-[10px] text-gray-400 text-center py-2">Sin cuotas específicas.</p>
                )}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setIsDialogOpen(false)}>Cancelar</Button>
            <Button type="button" onClick={handleSavePaymentMethod} className="bg-indigo-600 text-white">Guardar Cambios</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
};

export default ConfigurationPage;