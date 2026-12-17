import { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, MapPin, Route, BellRing } from 'lucide-react';

export interface DriverCalendarLoad {
  id: string;
  driver_id: string | null;
  product_name: string;
  origin_label: string;
  destination_label: string;
  pickup_date: string | null;
  route_duration_minutes?: number | null;
  status: string;
  weight_kg: number;
}

const dayKey = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
const localDate = (value: string) => new Date(value + 'T12:00:00');
const statusText: Record<string, string> = { accepted: 'Aceite', at_pickup: 'Na recolha', in_transit: 'Em trânsito', delivered: 'Entregue', agendado: 'Agendada', available: 'Disponível', open: 'Disponível' };

export default function DriverFreightCalendar({ loads }: { loads: DriverCalendarLoad[] }) {
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selectedDay, setSelectedDay] = useState(() => dayKey(new Date()));
  const monthLabel = month.toLocaleDateString('pt-AO', { month: 'long', year: 'numeric' });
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
    for (const load of loads) {
      if (!load.pickup_date || !load.driver_id) continue;
      const key = load.pickup_date.slice(0, 10);
      map.set(key, [...(map.get(key) || []), load]);
    }
    return map;
  }, [loads]);
  const selectedLoads = byDay.get(selectedDay) || [];
  const todayKey = dayKey(new Date());
  const reminders = loads.filter(load => load.driver_id && load.pickup_date && !['delivered', 'cancelled'].includes(load.status) && load.pickup_date >= todayKey).sort((a,b) => (a.pickup_date || '').localeCompare(b.pickup_date || '')).slice(0, 5);
  const selectedDate = localDate(selectedDay);
  return <section className="col-span-full space-y-4">
    <div className="overflow-hidden rounded-[26px] border border-white/70 bg-white/75 shadow-[0_18px_55px_rgba(15,70,42,0.10)] backdrop-blur-xl">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-[#075B35] to-[#16834B] px-5 py-5 text-white">
        <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-white/70">Agenda inteligente</p><h2 className="mt-1 text-xl font-extrabold">As tuas viagens</h2><p className="mt-1 text-sm text-white/75">Organiza compromissos sem bloquear automaticamente os dias anteriores.</p></div>
        <div className="flex items-center gap-2 rounded-2xl border border-white/20 bg-white/10 px-3 py-2 text-sm font-semibold backdrop-blur"><CalendarDays className="h-4 w-4"/> {loads.filter(load => load.driver_id && !['delivered','cancelled'].includes(load.status)).length} compromissos activos</div>
      </div>
      <div className="grid gap-5 p-4 sm:p-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(260px,0.8fr)]">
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
                {entries.length > 0 && <span className="mt-1 flex gap-1">{entries.slice(0,3).map((entry,index)=><i key={entry.id} className={`h-1.5 w-1.5 rounded-full ${entry.status === 'in_transit' ? 'bg-[#D49B34]' : 'bg-[#16834B]'}`}/>)}</span>}
                {entries.length > 1 && <span className="absolute right-1 top-1 text-[9px] font-bold">{entries.length}</span>}
              </button>;
            })}
          </div>
          <p className="mt-3 text-xs text-[#718075]">Os pontos verdes indicam compromissos agendados; o dourado identifica uma viagem em trânsito.</p>
        </div>
        <aside className="space-y-4">
          <div className="rounded-2xl border border-[#E4ECE4] bg-[#F8FAF7] p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-[#64806B]">Dia seleccionado</p>
            <h3 className="mt-1 text-lg font-extrabold capitalize text-[#193326]">{selectedDate.toLocaleDateString('pt-AO',{weekday:'long',day:'numeric',month:'long'})}</h3>
            {selectedLoads.length ? <div className="mt-3 space-y-2">{selectedLoads.map(load=><article key={load.id} className="rounded-xl border border-white bg-white p-3 shadow-sm"><div className="flex items-start justify-between gap-2"><strong className="text-sm text-[#193326]">{load.product_name}</strong><span className="rounded-full bg-[#E8F4EA] px-2 py-1 text-[10px] font-bold text-[#176B3A]">{statusText[load.status] || load.status}</span></div><p className="mt-2 flex items-center gap-1.5 text-xs text-[#68786C]"><MapPin className="h-3.5 w-3.5"/>{load.origin_label} → {load.destination_label}</p><p className="mt-1 flex items-center gap-1.5 text-xs text-[#68786C]"><Route className="h-3.5 w-3.5"/>{Number(load.weight_kg).toLocaleString('pt-AO')} kg{load.route_duration_minutes ? ` · ${Math.round(load.route_duration_minutes)} min estimados` : ''}</p></article>)}</div> : <p className="mt-3 rounded-xl border border-dashed border-[#D7E2D8] bg-white/70 p-4 text-sm text-[#758278]">Sem cargas agendadas para este dia. Podes aceitar outras viagens compatíveis.</p>}
          </div>
          <div className="rounded-2xl border border-[#E8DDBF] bg-[#FFFCF5] p-4">
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#92702D]"><BellRing className="h-4 w-4"/> Próximos lembretes</p>
            {reminders.length ? <div className="mt-3 space-y-3">{reminders.map(load=><div key={load.id} className="flex gap-2"><Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-[#B28732]"/><div><p className="text-sm font-bold text-[#44391F]">{load.product_name}</p><p className="text-xs text-[#7C6C48]">{localDate(load.pickup_date!).toLocaleDateString('pt-AO',{weekday:'short',day:'2-digit',month:'short'})} · {load.origin_label} → {load.destination_label}</p></div></div>)}</div> : <p className="mt-3 text-sm text-[#7C6C48]">Ainda não existem compromissos futuros.</p>}
            <p className="mt-3 text-[11px] leading-5 text-[#8C7B56]">Os avisos apresentados são lembretes da agenda ao abrir esta área. As notificações automáticas programadas serão ligadas à agenda numa etapa de backend própria.</p>
          </div>
        </aside>
      </div>
    </div>
  </section>;
}
