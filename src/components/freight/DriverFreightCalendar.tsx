import { useMemo, useState } from 'react';
import { BellRing, CalendarDays, ChevronLeft, ChevronRight, Clock3, MapPin, Route, PencilLine, Sparkles, Check, X } from 'lucide-react';
import { supabase } from '../../integrations/supabase/client';
import { toast } from 'sonner';

export interface DriverCalendarLoad {
  id: string;
  driver_id: string | null;
  product_name: string;
  origin_label: string;
  destination_label: string;
  pickup_date: string | null;
  pickup_window_start?: string | null;
  pickup_window_end?: string | null;
  expected_arrival_at?: string | null;
  route_duration_minutes?: number | null;
  schedule_buffer_before_minutes?: number | null;
  schedule_buffer_after_minutes?: number | null;
  status: string;
  weight_kg: number;
}

const luandaParts = (value: Date) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Luanda', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(value);
const dayKey = (date: Date) => luandaParts(date);
const asLuandaDate = (value: string) => new Date(value + 'T12:00:00+01:00');
const dateTimeInput = (value?: string | null) => {
  if (!value) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Luanda', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(value));
  const part = (name: string) => parts.find(item => item.type === name)?.value || '';
  return part('year') + '-' + part('month') + '-' + part('day') + 'T' + part('hour') + ':' + part('minute');
};
const toIsoLuanda = (value: string) => new Date(value + ':00+01:00').toISOString();
const formatDateTime = (value?: string | null) => value
  ? new Date(value).toLocaleString('pt-AO', { timeZone: 'Africa/Luanda', weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
  : 'Por definir';
const statusText: Record<string, string> = {
  accepted: 'Confirmada', selected: 'Escolhida pelo comprador · pagamento pendente', approved: 'Escolhida pelo comprador · pagamento pendente', legacy_assigned: 'Atribuição histórica · validar pagamento', at_pickup: 'Na recolha', in_transit: 'Em trânsito',
  delivered: 'Entregue', agendado: 'Agendada', available: 'Disponível', open: 'Disponível',
};

function getNextFreeSlot(loads: DriverCalendarLoad[]) {
  const now = Date.now();
  const intervals = loads
    .filter(load => ['accepted', 'selected', 'approved', 'legacy_assigned', 'at_pickup', 'in_transit'].includes(load.status))
    .map(load => {
      const scheduledStart = load.pickup_window_start ? new Date(load.pickup_window_start).getTime()
        : load.pickup_date ? new Date(load.pickup_date + 'T08:00:00+01:00').getTime() : now;
      const start = load.status === 'in_transit' ? Math.min(scheduledStart, now) : scheduledStart;
      const plannedEnd = load.expected_arrival_at ? new Date(load.expected_arrival_at).getTime()
        : start + Math.max(60, load.route_duration_minutes || 240) * 60000;
      const minimumActiveEnd = now + (load.status === 'in_transit' ? 4 * 60 * 60000 : 30 * 60000);
      const end = Math.max(plannedEnd, minimumActiveEnd)
        + Math.max(0, load.schedule_buffer_after_minutes ?? 120) * 60000;
      return {
        start: start - Math.max(0, load.schedule_buffer_before_minutes ?? 60) * 60000,
        end,
      };
    })
    .sort((a, b) => a.start - b.start);
  let cursor = now;
  for (const interval of intervals) {
    if (interval.end <= cursor) continue;
    if (interval.start > cursor) break;
    cursor = Math.max(cursor, interval.end);
  }
  return new Date(cursor);
}

export default function DriverFreightCalendar({ loads, selectedProposals = [], onScheduleUpdated }: { loads: DriverCalendarLoad[]; selectedProposals?: DriverCalendarLoad[]; onScheduleUpdated?: () => void }) {
  const calendarLoads = useMemo(() => {
    const byId = new Map(selectedProposals.map((load) => [load.id, load]));
    loads.forEach((load) => byId.set(load.id, load));
    return [...byId.values()];
  }, [loads, selectedProposals]);
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selectedDay, setSelectedDay] = useState(() => dayKey(new Date()));
  const [editingLoadId, setEditingLoadId] = useState<string | null>(null);
  const [editingStart, setEditingStart] = useState('');
  const [editingEnd, setEditingEnd] = useState('');
  const [saving, setSaving] = useState(false);
  const monthLabel = month.toLocaleDateString('pt-AO', { month: 'long', year: 'numeric', timeZone: 'Africa/Luanda' });
  const calendarDays = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1);
    const offset = (first.getDay() + 6) % 7;
    const start = new Date(first);
    start.setDate(first.getDate() - offset);
    return Array.from({ length: 42 }, (_, index) => {
      const day = new Date(start);
      day.setDate(start.getDate() + index);
      return day;
    });
  }, [month]);
  const byDay = useMemo(() => {
    const map = new Map<string, DriverCalendarLoad[]>();
    for (const load of calendarLoads) {
      if (!load.driver_id) continue;
      const key = load.pickup_window_start ? dayKey(new Date(load.pickup_window_start)) : load.pickup_date;
      if (!key) continue;
      map.set(key, [...(map.get(key) || []), load]);
    }
    return map;
  }, [calendarLoads]);
  const selectedLoads = byDay.get(selectedDay) || [];
  const reminders = loads
    .filter(load => load.driver_id && load.status === 'accepted' && load.pickup_window_start && new Date(load.pickup_window_start).getTime() >= Date.now())
    .sort((a, b) => (a.pickup_window_start || '').localeCompare(b.pickup_window_start || '')).slice(0, 5);
  const nextFreeSlot = useMemo(() => getNextFreeSlot(calendarLoads), [calendarLoads]);
  const selectedDate = asLuandaDate(selectedDay);

  const openReschedule = (load: DriverCalendarLoad) => {
    const start = load.pickup_window_start || (load.pickup_date ? load.pickup_date + 'T08:00:00+01:00' : null);
    const startDate = start ? new Date(start) : new Date(Date.now() + 60 * 60000);
    const endDate = load.pickup_window_end ? new Date(load.pickup_window_end) : new Date(startDate.getTime() + 2 * 60 * 60000);
    setEditingStart(dateTimeInput(startDate.toISOString()));
    setEditingEnd(dateTimeInput(endDate.toISOString()));
    setEditingLoadId(load.id);
  };

  const saveSchedule = async () => {
    if (!editingLoadId || !editingStart || !editingEnd) return;
    const start = toIsoLuanda(editingStart);
    const end = toIsoLuanda(editingEnd);
    if (new Date(end).getTime() <= new Date(start).getTime()) {
      toast.error('O fim da janela tem de ser posterior ao início.');
      return;
    }
    setSaving(true);
    const { error } = await (supabase as any).rpc('update_driver_freight_schedule', {
      p_freight_load_id: editingLoadId,
      p_pickup_window_start: start,
      p_pickup_window_end: end,
    });
    setSaving(false);
    if (error) {
      toast.error(error.message || 'Não foi possível actualizar a agenda.');
      return;
    }
    toast.success('Horário actualizado. O comprador e o fornecedor foram notificados.');
    setEditingLoadId(null);
    onScheduleUpdated?.();
  };

  return <section className="col-span-full space-y-4">
    <div className="overflow-hidden rounded-[26px] border border-white/70 bg-white/75 shadow-[0_18px_55px_rgba(15,70,42,0.10)] backdrop-blur-xl">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-[#075B35] to-[#16834B] px-5 py-5 text-white">
        <div><p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-white/70"><Sparkles className="h-3.5 w-3.5"/> Planeamento inteligente</p><h2 className="mt-1 text-xl font-extrabold">Agenda de transporte</h2><p className="mt-1 text-sm text-white/75">A disponibilidade é calculada por horário, duração da rota e pausas — não por dias inteiros.</p></div>
        <div className="flex items-center gap-2 rounded-2xl border border-white/20 bg-white/10 px-3 py-2 text-sm font-semibold backdrop-blur"><CalendarDays className="h-4 w-4"/> {calendarLoads.filter(load => ['accepted','selected','approved','legacy_assigned','at_pickup','in_transit'].includes(load.status)).length} reservas e compromissos</div>
      </div>
      <div className="grid gap-5 p-4 sm:p-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(280px,0.8fr)]">
        <div>
          <div className="mb-4 flex items-center justify-between gap-3">
            <button type="button" aria-label="Mês anterior" onClick={() => setMonth(value => new Date(value.getFullYear(), value.getMonth()-1, 1))} className="grid h-10 w-10 place-items-center rounded-xl border bg-white shadow-sm"><ChevronLeft className="h-4 w-4"/></button>
            <h3 className="text-base font-extrabold capitalize text-[#193326]">{monthLabel}</h3>
            <button type="button" aria-label="Mês seguinte" onClick={() => setMonth(value => new Date(value.getFullYear(), value.getMonth()+1, 1))} className="grid h-10 w-10 place-items-center rounded-xl border bg-white shadow-sm"><ChevronRight className="h-4 w-4"/></button>
          </div>
          <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-bold uppercase text-[#718075]">{['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'].map(day => <div key={day} className="py-2">{day}</div>)}</div>
          <div className="grid grid-cols-7 gap-1.5">
            {calendarDays.map(day => {
              const key = dayKey(day);
              const entries = byDay.get(key) || [];
              const currentMonth = day.getMonth() === month.getMonth();
              const selected = key === selectedDay;
              return <button key={key} type="button" onClick={() => setSelectedDay(key)} className={`relative flex min-h-[62px] flex-col items-center justify-center rounded-xl border text-sm transition-all sm:min-h-[76px] ${selected ? 'border-[#0B7A45] bg-[#E7F4EA] font-extrabold text-[#075B35] shadow-inner' : currentMonth ? 'border-[#E7ECE7] bg-white text-[#34483A] hover:border-[#A9CDB4]' : 'border-transparent bg-[#F7F9F7] text-[#B6BFB7]'}`}>
                <span>{day.getDate()}</span>
                {entries.length > 0 && <span className="mt-1 flex gap-1">{entries.slice(0,3).map(entry=><i key={entry.id} className={`h-1.5 w-1.5 rounded-full ${entry.status === 'in_transit' ? 'bg-[#D49B34]' : 'bg-[#16834B]'}`}/>)}</span>}
                {entries.length > 1 && <span className="absolute right-1 top-1 text-[9px] font-bold">{entries.length}</span>}
              </button>;
            })}
          </div>
          <p className="mt-3 text-xs text-[#718075]">Verde: recolha agendada. Dourado: viagem em trânsito. Selecciona um dia para ver e gerir os horários.</p>
        </div>
        <aside className="space-y-4">
          <div className="rounded-2xl border border-[#D7E8DA] bg-gradient-to-br from-[#F4FBF5] to-white p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)]">
            <p className="text-xs font-bold uppercase tracking-wide text-[#64806B]">Próxima janela livre calculada</p>
            <h3 className="mt-1 text-lg font-extrabold capitalize text-[#193326]">{formatDateTime(nextFreeSlot.toISOString())}</h3>
            <p className="mt-1 text-xs leading-5 text-[#718075]">O sistema mostra a primeira janela base livre. Ao escolher uma nova carga, o backend ajusta a disponibilidade à distância entre o destino anterior e a nova origem, além da duração e das pausas.</p>
          </div>
          <div className="rounded-2xl border border-[#E4ECE4] bg-[#F8FAF7] p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-[#64806B]">Dia seleccionado</p>
            <h3 className="mt-1 text-lg font-extrabold capitalize text-[#193326]">{selectedDate.toLocaleDateString('pt-AO',{weekday:'long',day:'numeric',month:'long',timeZone:'Africa/Luanda'})}</h3>
            {selectedLoads.length ? <div className="mt-3 space-y-2">{selectedLoads.map(load=><article key={load.id} className="rounded-xl border border-white bg-white p-3 shadow-sm">
              <div className="flex items-start justify-between gap-2"><strong className="text-sm text-[#193326]">{load.product_name}</strong><span className="rounded-full bg-[#E8F4EA] px-2 py-1 text-[10px] font-bold text-[#176B3A]">{statusText[load.status] || load.status}</span></div>
              <p className="mt-2 flex items-center gap-1.5 text-xs text-[#68786C]"><MapPin className="h-3.5 w-3.5"/>{load.origin_label} → {load.destination_label}</p>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-[#68786C]"><Route className="h-3.5 w-3.5"/>{Number(load.weight_kg).toLocaleString('pt-AO')} kg{load.route_duration_minutes ? ` · ${Math.round(load.route_duration_minutes)} min de rota` : ''}</p>
              <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-[#176B3A]"><Clock3 className="h-3.5 w-3.5"/>Recolha: {formatDateTime(load.pickup_window_start)} · chegada estimada: {formatDateTime(load.expected_arrival_at)}</p>
              {load.status === 'selected' && <p className="mt-2 rounded-lg bg-amber-50 px-2 py-1.5 text-[10px] font-semibold text-amber-800">O comprador escolheu esta proposta. A atribuição aguarda a confirmação do pagamento pela AgriLink; não depende de veto do fornecedor.</p>}
              {load.status === 'accepted' && <button type="button" onClick={()=>openReschedule(load)} className="mt-3 inline-flex min-h-9 items-center gap-2 rounded-xl border border-[#C8DCCB] bg-[#F4FAF5] px-3 text-xs font-bold text-[#176B3A] hover:bg-[#E8F4EA]"><PencilLine className="h-3.5 w-3.5"/>Reagendar recolha</button>}
              {editingLoadId === load.id && <div className="mt-3 space-y-2 rounded-xl border border-[#DCE8DD] bg-[#F8FBF8] p-3">
                <label className="grid gap-1 text-[11px] font-bold text-[#425A48]">Início da janela<input type="datetime-local" value={editingStart} onChange={event=>setEditingStart(event.target.value)} className="min-h-10 rounded-lg border bg-white px-2 text-sm"/></label>
                <label className="grid gap-1 text-[11px] font-bold text-[#425A48]">Fim da janela<input type="datetime-local" value={editingEnd} onChange={event=>setEditingEnd(event.target.value)} className="min-h-10 rounded-lg border bg-white px-2 text-sm"/></label>
                <p className="text-[10px] leading-4 text-[#718075]">A alteração só é aceite se não colidir com outra viagem. Comprador e fornecedor recebem uma notificação.</p>
                <div className="flex gap-2"><button type="button" disabled={saving} onClick={()=>void saveSchedule()} className="inline-flex min-h-9 flex-1 items-center justify-center gap-1 rounded-lg bg-[#0B7541] px-3 text-xs font-bold text-white disabled:opacity-50">{saving?<Clock3 className="h-3.5 w-3.5 animate-spin"/>:<Check className="h-3.5 w-3.5"/>}Guardar horário</button><button type="button" disabled={saving} onClick={()=>setEditingLoadId(null)} className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border bg-white px-3 text-xs font-bold text-[#536257]"><X className="h-3.5 w-3.5"/>Cancelar</button></div>
              </div>}
            </article>)}</div> : <p className="mt-3 rounded-xl border border-dashed border-[#D7E2D8] bg-white/70 p-4 text-sm text-[#758278]">Sem cargas agendadas para este dia. Podes propor outras viagens compatíveis com a tua disponibilidade.</p>}
          </div>
          <div className="rounded-2xl border border-[#E8DDBF] bg-[#FFFCF5] p-4">
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#92702D]"><BellRing className="h-4 w-4"/> Próximos lembretes</p>
            {reminders.length ? <div className="mt-3 space-y-3">{reminders.map(load=><div key={load.id} className="flex gap-2"><Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-[#B28732]"/><div><p className="text-sm font-bold text-[#44391F]">{load.product_name}</p><p className="text-xs text-[#7C6C48]">{formatDateTime(load.pickup_window_start)} · {load.origin_label} → {load.destination_label}</p></div></div>)}</div> : <p className="mt-3 text-sm text-[#7C6C48]">Ainda não existem compromissos futuros.</p>}
            <p className="mt-3 text-[11px] leading-5 text-[#8C7B56]">Lembretes automáticos: 24 horas, 2 horas e 30 minutos antes da recolha. Também são enviados ao comprador e ao fornecedor.</p>
          </div>
        </aside>
      </div>
    </div>
  </section>;
}
