'use client'
import { useEffect, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { useAuth } from '../../../lib/auth-context'
import { nombreDeUsuario } from '../../../lib/sectores-usuario'

// Desvinculaciones de psicólogos: Talent carga a quién desvinculó y Sofi (Admin) le retiene los honorarios.
const ESTADOS = ['Pendiente', 'Retenido', 'Liberado'] as const
const MONEDA_POR_PAIS: Record<string, string> = { Argentina: 'ARS', Uruguay: 'UYU', Exterior: 'USD' }
const BADGE: Record<string, { bg: string, color: string }> = {
  Pendiente: { bg: '#FCD07F', color: '#374151' },
  Retenido: { bg: '#75B781', color: '#fff' },
  Liberado: { bg: '#E5E7EB', color: '#374151' },
}
const hoy = () => new Date().toISOString().split('T')[0]
const fmtFecha = (f: string) => f ? f.split('-').reverse().join('/') : '—'
const fmtMonto = (n: any) => n == null || n === '' ? '—' : Number(n).toLocaleString('es-AR')

const inp = { width: '100%', padding: '9px 11px', borderRadius: 8, border: '1.5px solid #E5E7EB', fontSize: 13, boxSizing: 'border-box' as const, fontFamily: 'inherit' }
const lbl = { fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 4 } as const

export default function DesvinculacionesPage() {
  const { user } = useAuth()
  const yo = nombreDeUsuario(user?.email || '') || user?.email || ''
  const [rows, setRows] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [filtro, setFiltro] = useState<string>('Pendiente')
  const vacio = { psi_nombre: '', psi_mail: '', pais: 'Argentina', fecha_desvinculacion: hoy(), monto_retener: '', moneda: 'ARS', motivo: '' }
  const [form, setForm] = useState(vacio)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  async function load() {
    const { data, error } = await supabase.from('desvinculaciones').select('*').order('created_at', { ascending: false })
    if (error) setError('No se pudo cargar: ' + error.message)
    setRows(data || [])
    setLoading(false)
  }
  useEffect(() => { load() }, [])

  async function crear() {
    if (!form.psi_nombre.trim()) { setError('Completá el nombre del psicólogo.'); return }
    setGuardando(true); setError('')
    const { error } = await supabase.from('desvinculaciones').insert({
      psi_nombre: form.psi_nombre.trim(), psi_mail: form.psi_mail.trim() || null, pais: form.pais,
      fecha_desvinculacion: form.fecha_desvinculacion || hoy(),
      monto_retener: form.monto_retener === '' ? null : Number(form.monto_retener), moneda: form.moneda,
      motivo: form.motivo.trim() || null, cargado_por: yo || null, estado: 'Pendiente',
    })
    setGuardando(false)
    if (error) { setError('Error al guardar: ' + error.message); return }
    setForm(vacio); setFiltro('Pendiente'); load()
  }

  async function cambiarEstado(d: any, estado: string) {
    await supabase.from('desvinculaciones').update({ estado, resuelto_por: estado === 'Pendiente' ? null : (yo || null), resuelto_en: estado === 'Pendiente' ? null : new Date().toISOString() }).eq('id', d.id)
    load()
  }
  async function guardarNota(d: any, nota: string) {
    if ((d.nota_admin || '') === nota) return
    await supabase.from('desvinculaciones').update({ nota_admin: nota || null }).eq('id', d.id)
    load()
  }
  async function guardarMonto(d: any, valor: string) {
    const n = valor === '' ? null : Number(valor)
    if (n === (d.monto_retener == null ? null : Number(d.monto_retener))) return
    await supabase.from('desvinculaciones').update({ monto_retener: n }).eq('id', d.id)
    load()
  }
  async function eliminar(d: any) {
    if (!confirm(`¿Eliminar la desvinculación de ${d.psi_nombre}? Esta acción no se puede deshacer.`)) return
    await supabase.from('desvinculaciones').delete().eq('id', d.id)
    load()
  }

  const cuenta = (e: string) => rows.filter(r => r.estado === e).length
  const filtradas = filtro === 'Todas' ? rows : rows.filter(r => r.estado === filtro)

  return (
    <div style={{ padding: 24 }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, color: '#264534', marginBottom: 4 }}>Desvinculaciones</h1>
      <p style={{ fontSize: 13, color: '#6B7280', marginBottom: 20 }}>Talent carga al psicólogo que desvinculó y Admin (Sofi) le retiene los honorarios. Cuando se retienen, se marca <b>Retenido</b>; si después se le pagan, <b>Liberado</b>.</p>

      <div style={{ background: '#fff', border: '1.5px solid #E5E7EB', borderRadius: 12, padding: 18, marginBottom: 24, maxWidth: 900 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: '#264534', marginBottom: 12 }}>+ Nueva desvinculación</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
          <div><label style={lbl}>Psicólogo *</label><input value={form.psi_nombre} onChange={e => setForm({ ...form, psi_nombre: e.target.value })} style={inp} /></div>
          <div><label style={lbl}>Email psicólogo</label><input type="email" value={form.psi_mail} onChange={e => setForm({ ...form, psi_mail: e.target.value })} style={inp} /></div>
          <div><label style={lbl}>País</label>
            <select value={form.pais} onChange={e => setForm({ ...form, pais: e.target.value, moneda: MONEDA_POR_PAIS[e.target.value] || form.moneda })} style={inp}>
              <option>Argentina</option><option>Uruguay</option><option>Exterior</option>
            </select></div>
          <div><label style={lbl}>Fecha de desvinculación</label><input type="date" value={form.fecha_desvinculacion} onChange={e => setForm({ ...form, fecha_desvinculacion: e.target.value })} style={inp} /></div>
          <div><label style={lbl}>Honorarios a retener</label><input type="number" value={form.monto_retener} onChange={e => setForm({ ...form, monto_retener: e.target.value })} placeholder="Si no sabés, dejalo vacío" style={inp} /></div>
          <div><label style={lbl}>Moneda</label>
            <select value={form.moneda} onChange={e => setForm({ ...form, moneda: e.target.value })} style={inp}>
              <option>ARS</option><option>UYU</option><option>USD</option>
            </select></div>
        </div>
        <div style={{ marginTop: 12 }}>
          <label style={lbl}>Motivo / detalle</label>
          <textarea value={form.motivo} onChange={e => setForm({ ...form, motivo: e.target.value })} rows={3} placeholder="Por qué se desvincula, pacientes activos, qué hay que retener..." style={{ ...inp, resize: 'vertical' }} />
        </div>
        {error && <p style={{ color: '#EF4444', fontSize: 13, marginTop: 8 }}>{error}</p>}
        <button onClick={crear} disabled={guardando} style={{ marginTop: 12, background: '#007271', color: '#fff', border: 'none', borderRadius: 8, padding: '10px 18px', fontSize: 14, fontWeight: 700, cursor: guardando ? 'not-allowed' : 'pointer', opacity: guardando ? 0.7 : 1 }}>
          {guardando ? 'Guardando...' : 'Cargar desvinculación'}
        </button>
        {yo && <span style={{ fontSize: 11, color: '#9CA3AF', marginLeft: 10 }}>Se carga como {yo}</span>}
      </div>

      <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
        {[...ESTADOS, 'Todas'].map(e => (
          <button key={e} onClick={() => setFiltro(e)} style={{ border: filtro === e ? '2px solid #264534' : '1.5px solid #E5E7EB', background: filtro === e ? '#264534' : '#fff', color: filtro === e ? '#fff' : '#374151', borderRadius: 8, padding: '6px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
            {e}{e !== 'Todas' ? ` (${cuenta(e)})` : ` (${rows.length})`}
          </button>
        ))}
      </div>

      {loading ? <p>Cargando...</p> : filtradas.length === 0 ? <p style={{ color: '#9CA3AF' }}>No hay desvinculaciones {filtro !== 'Todas' ? `en estado ${filtro.toLowerCase()}` : ''}.</p> : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: '#F9FAFB' }}>
                {['Fecha', 'Psicólogo', 'País', 'Motivo', 'A retener', 'Cargado por', 'Estado', 'Nota de Admin', 'Acciones'].map(h => (
                  <th key={h} style={{ padding: '10px 12px', textAlign: 'left', fontWeight: 600, color: '#374151', borderBottom: '1px solid #E5E7EB', whiteSpace: 'nowrap' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtradas.map(d => (
                <tr key={d.id} style={{ borderBottom: '1px solid #F3F4F6', verticalAlign: 'top' }}>
                  <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>{fmtFecha(d.fecha_desvinculacion)}</td>
                  <td style={{ padding: '10px 12px' }}>
                    <div style={{ fontWeight: 600 }}>{d.psi_nombre}</div>
                    {d.psi_mail && <div style={{ fontSize: 11, color: '#6B7280' }}>{d.psi_mail}</div>}
                  </td>
                  <td style={{ padding: '10px 12px' }}>{d.pais || '—'}</td>
                  <td style={{ padding: '10px 12px', maxWidth: 280, whiteSpace: 'pre-wrap' }}>{d.motivo || '—'}</td>
                  <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                    <input type="number" defaultValue={d.monto_retener ?? ''} key={d.id + String(d.monto_retener)} onBlur={e => guardarMonto(d, e.target.value)} placeholder="—"
                      style={{ width: 100, border: '1px solid #E5E7EB', borderRadius: 6, padding: '4px 6px', fontSize: 12, fontWeight: 600, textAlign: 'right' }} />
                    <span style={{ fontSize: 11, color: '#6B7280', marginLeft: 4 }}>{d.moneda || ''}</span>
                  </td>
                  <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>{d.cargado_por || '—'}</td>
                  <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                    <span style={{ background: BADGE[d.estado]?.bg, color: BADGE[d.estado]?.color, borderRadius: 6, padding: '2px 8px', fontSize: 11, fontWeight: 600 }}>{d.estado}</span>
                    {d.resuelto_por && d.estado !== 'Pendiente' && <div style={{ fontSize: 10, color: '#9CA3AF', marginTop: 3 }}>{d.resuelto_por} · {fmtFecha((d.resuelto_en || '').slice(0, 10))}</div>}
                  </td>
                  <td style={{ padding: '10px 12px' }}>
                    <input type="text" defaultValue={d.nota_admin || ''} key={d.id + (d.nota_admin || '')} onBlur={e => guardarNota(d, e.target.value.trim())} placeholder="Ej: retenido de la liquidación de dic."
                      style={{ width: 190, border: '1px solid #E5E7EB', borderRadius: 6, padding: '4px 8px', fontSize: 12 }} />
                  </td>
                  <td style={{ padding: '10px 12px' }}>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {d.estado !== 'Retenido' && <button onClick={() => cambiarEstado(d, 'Retenido')} style={{ background: '#75B781', color: '#fff', border: 'none', borderRadius: 6, padding: '5px 10px', fontSize: 11, cursor: 'pointer', fontWeight: 600 }}>Marcar retenido</button>}
                      {d.estado === 'Retenido' && <button onClick={() => cambiarEstado(d, 'Liberado')} style={{ background: '#007271', color: '#fff', border: 'none', borderRadius: 6, padding: '5px 10px', fontSize: 11, cursor: 'pointer', fontWeight: 600 }}>Liberar</button>}
                      {d.estado !== 'Pendiente' && <button onClick={() => cambiarEstado(d, 'Pendiente')} style={{ background: 'transparent', color: '#6B7280', border: '1px solid #E5E7EB', borderRadius: 6, padding: '5px 10px', fontSize: 11, cursor: 'pointer', fontWeight: 600 }}>Volver a pendiente</button>}
                      <button onClick={() => eliminar(d)} style={{ background: 'transparent', color: '#EF4444', border: '1px solid #FECACA', borderRadius: 6, padding: '5px 10px', fontSize: 11, cursor: 'pointer', fontWeight: 600 }}>Eliminar</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
