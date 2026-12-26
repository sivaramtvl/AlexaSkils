import React, { useState, useMemo } from 'react';
import { Check, Share2, Calendar, Sparkles, RotateCcw } from 'lucide-react';

const RATE = 30;
const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

export default function App() {
  const today = todayIST();
  const [selectedDay, setSelectedDay] = useState('today');
  const [entries, setEntries] = useState({ [today]: { packets: 1, price: RATE, source: 'ui' } });
  const [undoState, setUndoState] = useState(null);

  const activeDate = useMemo(() => {
    if (selectedDay === 'today') return today;
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  }, [selectedDay, today]);

  const summary = useMemo(() => {
    const vals = Object.values(entries);
    const totalPackets = vals.reduce((s, e) => s + e.packets, 0);
    const totalAmount = vals.reduce((s, e) => s + e.packets * e.price, 0);
    return { totalPackets, totalAmount };
  }, [entries]);

  const logPackets = (packets) => {
    const prev = entries[activeDate];
    setEntries((cur) => ({ ...cur, [activeDate]: { packets, price: RATE, source: 'ui' } }));
    setUndoState({ date: activeDate, prev });
    setTimeout(() => setUndoState(null), 4000);
  };

  const shareWhatsApp = () => {
    const text = `Milk Bill (Up to ${today})\nTotal: ${summary.totalPackets} pkts · ₹${summary.totalAmount}`;
    if (navigator.share) {
      navigator.share({ title: 'Milk Bill', text });
    } else {
      navigator.clipboard?.writeText(text);
      alert('Copied WhatsApp summary!');
    }
  };

  const currentPackets = entries[activeDate]?.packets;

  return (
    <div style={{ maxWidth: 460, margin: '0 auto', fontFamily: 'system-ui, sans-serif', padding: 16, background: '#f8fafc', minHeight: '100vh' }}>
      {/* Sticky Header */}
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, background: '#fff', padding: 16, borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.08)' }}>
        <div>
          <div style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>ACTIVE CYCLE</div>
          <div style={{ fontSize: 16, fontWeight: 700, color: '#0f172a' }}>Up to {today}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#059669' }}>{summary.totalPackets} pkts</div>
          <div style={{ fontSize: 14, fontWeight: 600, color: '#334155' }}>₹{summary.totalAmount}</div>
        </div>
      </header>

      {/* Hero Quick-Log Card */}
      <section style={{ background: '#fff', padding: 16, borderRadius: 16, boxShadow: '0 1px 3px rgba(0,0,0,0.08)', marginBottom: 16 }}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
          {['today', 'yesterday'].map((d) => (
            <button
              key={d}
              onClick={() => setSelectedDay(d)}
              style={{
                flex: 1, padding: '8px 12px', borderRadius: 10, border: 'none', cursor: 'pointer', fontWeight: 600,
                background: selectedDay === d ? '#0f172a' : '#f1f5f9',
                color: selectedDay === d ? '#fff' : '#475569'
              }}
            >
              {d === 'today' ? `Today (${today.slice(5)})` : 'Yesterday'}
            </button>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10 }}>
          {[0, 1, 2, 3].map((n) => (
            <button
              key={n}
              onClick={() => logPackets(n)}
              style={{
                padding: '16px 0', borderRadius: 12, border: currentPackets === n ? '2px solid #059669' : '1px solid #e2e8f0',
                background: currentPackets === n ? '#ecfdf5' : '#fff', fontSize: 18, fontWeight: 700, cursor: 'pointer'
              }}
            >
              {n === 0 ? '0 · None' : n}
            </button>
          ))}
        </div>
      </section>

      {/* Settlement Action */}
      <button
        onClick={shareWhatsApp}
        style={{ width: '100%', padding: 14, borderRadius: 12, border: 'none', background: '#059669', color: '#fff', fontWeight: 700, fontSize: 15, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, cursor: 'pointer' }}
      >
        <Share2 size={18} /> Copy / Share WhatsApp Bill
      </button>

      {undoState && (
        <div style={{ position: 'fixed', bottom: 20, left: '50%', transform: 'translateX(-50%)', background: '#0f172a', color: '#fff', padding: '10px 16px', borderRadius: 99, display: 'flex', alignItems: 'center', gap: 12 }}>
          <span>Logged for {undoState.date}</span>
          <button
            onClick={() => {
              setEntries((cur) => {
                const next = { ...cur };
                if (undoState.prev) next[undoState.date] = undoState.prev;
                else delete next[undoState.date];
                return next;
              });
              setUndoState(null);
            }}
            style={{ background: 'none', border: 'none', color: '#38bdf8', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}
          >
            <RotateCcw size={14} /> Undo
          </button>
        </div>
      )}
    </div>
  );
}
