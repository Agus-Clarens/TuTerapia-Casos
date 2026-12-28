'use client'
import { useEffect, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { useAuth } from '../../../lib/auth-context'
import { nombreDeUsuario, sectoresDeUsuario } from '../../../lib/sectores-usuario'

// Confirmar pagos de sesiones: CX carga al paciente que pagó (una sesión o la diferencia) y al que ya le
// cambió la modalidad o le agregó sesiones, con el comprobante. Admin al otro día chequea que el pago
// haya entrado y lo marca como confirmado (o "No entró").
const ESTADOS = ['Pendiente', 'Confirmado', 'No entró'] as const
const ACCIONES = ['Le cambié la modalidad', 'Le agregué sesiones'] as const
const MONEDA_POR_PAIS: Record<string, string> = { Argentina: 'ARS', Uruguay: 'UYU', Exterior: 'USD' }
const BADGE: Record<string, { bg: string, color: string }> = {
  Pendiente: { bg: '#FCD07F', color: '#374151' },
  Confirmado: { bg: '#75B781', color: '#fff' },
  'No entró': { bg: '#FECACA', color: '#991B1B' },
}
const BUCKET = 'comprobantes-sesiones'
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' })
const fmtFecha = (f: string) => f ? f.split('-').reverse().join('/') : '—'
const fmtMonto = (n: any) => n == null ? '' : Number(n).toLocaleString('es-AR')

const inp = { width: '100%', padding: '9px 11px', borderRadius: 8, border: '1.5px solid #E5E7EB', fontSize: 13, boxSizing: 'border-box' as const, fontFamily: 'inherit' }
const lbl = { fontSize: 12, fontWeight: 600, color: '#374151', display: 'block', marginBottom: 4 } as const
const btn = (bg: string, color = '#fff', border = 'none') => ({ background: bg, color, border, borderRadius: 6, padding: '5px 10px', fontSize: 11, cursor: 'pointer', fontWeight: 600 } as const)

export default function ConfirmarPagosPage() {
  const { user } = useAuth()
  const email = user?.email || ''
  const yo = nombreDeUsuario(email) || email
  const sectores = sectoresDeUsuario(email)
  const puedeConfirmar = !sectores || sectores.includes('Admin') // Admin y directores
  const [rows, setRows] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [filtro, setFiltro] = useState<string>('Pendiente')
  const vacio = { paciente_nombre: '', paciente_mail: '', pais: 'Argentina', accion: '', detalle: '', fecha_pago: hoy(), monto: '', moneda: 'ARS', id_pago: '' }
  const [form, setForm] = useState(vacio)
  const [archivo, setArchivo] = useState<File | null>(null)
  const [inputKey, setInputKey] = useState(0)
  const [guardando, setGuardando] = useState(false)
  const [descargando, setDescargando] = useState(false)
  const [error, setError] = useState('')

  async function load() {
    const { data, error } = await supabase.from('pagos_sesiones').select('*').order('created_at', { ascending: false })
    if (error) setError('No se pudo cargar: ' + error.message)
    setRows(data || [])
    setLoading(false)
  }
  useEffect(() => { load() }, [])

  async function crear() {
    if (!form.paciente_nombre.trim()) { setError('Completá el nombre del paciente.'); return }
    if (!form.paciente_mail.trim()) { setError('Completá el mail del paciente.'); return }
    if (!form.accion) { setError('Elegí qué le hiciste: cambiaste la modalidad o agregaste sesiones.'); return }
    if (!archivo && !form.id_pago.trim()) { setError('Subí la captura del comprobante o poné el número/ID del pago.'); return }
    setGuardando(true); setError('')
    let comprobante_path: string | null = null
    if (archivo) {
      const safe = archivo.name.replace(/[^\w.\-]+/g, '_')
      comprobante_path = `${hoy()}/${crypto.randomUUID()}-${safe}`
      const { error: upErr } = await supabase.storage.from(BUCKET).upload(comprobante_path, archivo, { upsert: false })
      if (upErr) { setGuardando(false); setError('No se pudo subir el comprobante: ' + upErr.message); return }
    }
    const { error } = await supabase.from('pagos_sesiones').insert({
      paciente_nombre: form.paciente_nombre.trim(), paciente_mail: form.paciente_mail.trim().toLowerCase(), pais: form.pais,
      accion: form.accion, detalle: form.detalle.trim() || null, fecha_pago: form.fecha_pago || hoy(),
      monto: form.monto === '' ? null : Number(form.monto), moneda: form.moneda, id_pago: form.id_pago.trim() || null,
      comprobante_path, comprobante_nombre: archivo?.name || null, cargado_por: yo || null, estado: 'Pendiente',
    })
    setGuardando(false)
    if (error) {
      if (comprobante_path) await supabase.storage.from(BUCKET).remove([comprobante_path])
      setError('Error al guardar: ' + error.message); return
    }
    setForm(vacio); setArchivo(null); setInputKey(k => k + 1); setFiltro('Pendiente'); load()
  }

  async function verComprobante(r: any) {
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(r.comprobante_path, 120)
    if (error || !data) { alert('No se pudo abrir el comprobante.'); return }
    window.open(data.signedUrl, '_blank')
  }

  // Descarga de una todos los comprobantes de la lista que se está viendo
  async function descargarTodos(lista: any[]) {
    const conArchivo = lista.filter(r => r.comprobante_path)
    if (conArchivo.length === 0) { alert('No hay comprobantes para descargar en esta lista.'); return }
    setDescargando(true)
    for (const r of conArchivo) {
      const { data } = await supabase.storage.from(BUCKET).download(r.comprobante_path)
      if (!data) continue
      const ext = (r.comprobante_nombre || '').split('.').pop() || 'png'
      const nombre = `${(r.fecha_pago || '').replaceAll('-', '')} ${r.paciente_nombre} ${r.pais || ''}`.trim().replace(/[^\wÀ-ÿ .\-]+/g, '') + '.' + ext
      const url = URL.createObjectURL(data)
      const a = document.createElement('a'); a.href = url; a.download = nombre
      document.body.appendChild(a); a.click(); a.remove()
      URL.revokeObjectURL(url)
      await new Promise(res => setTimeout(res, 400))
    }
    setDescargando(false)
  }

  async function cambiarEstado(r: any, estado: string) {
    await supabase.from('pagos_sesiones').update({
      estado, revisado_por: estado === 'Pendiente' ? null : (yo || null), revisado_en: estado === 'Pendiente' ? null : new Date().toISOString(),
    }).eq('id', r.id)
    load()
  }
  async function guardarNota(r: any, nota: string) {
    if ((r.nota_admin || '') === nota) return
    await supabase.from('pagos_sesiones').update({ nota_admin: nota || null }).eq('id', r.id)
    load()
  }
  async function eliminar(r: any) {
    if (!confirm(`¿Eliminar el pago de ${r.paciente_nombre}? Esta acción no se puede deshacer.`)) return
    if (r.comprobante_path) await supabase.storage.from(BUCKET).remove([r.comprobante_path])
    await supabase.from('pagos_sesiones').delete().eq('id', r.id)
    load()
  }

  const cuenta = (e: string) => rows.filter(r => r.estado === e).length
  const filtradas = filtro === 'Todos' ? rows : rows.filter(r => r.estado === filtro)

  return (
    <div style={{ padding: 24 }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, color: '#264534', marginBottom: 4 }}>Confirmar pagos de sesiones</h1>
      <p style={{ fontSize: 13, color: '#6B7280', marginBottom: 20, maxWidth: 900 }}>
        CX carga al paciente que pagó una sesión o la diferencia, con el comprobante. Admin al otro día chequea que el pago haya entrado y lo marca como <b>Confirmado</b> (o <b>No entró</b> si no aparece).
      </p>

      <div style={{ background: '#fff', border: '1.5px solid #E5E7EB', borderRadius: 12, padding: 18, marginBottom: 24, maxWidth: 900 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: '#264534', marginBottom: 12 }}>+ Cargar pago</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
          <div><label style={lbl}>Nombre del paciente *</label><input value={form.paciente_nombre} onChange={e => setForm({ ...form, paciente_nombre: e.target.value })} style={inp} /></div>
          <div><label style={lbl}>Mail del paciente *</label><input type="email" value={form.paciente_mail} onChange={e => setForm({ ...form, paciente_mail: e.target.value })} style={inp} /></div>
          <div><label style={lbl}>País *</label>
            <select value={form.pais} onChange={e => setForm({ ...form, pais: e.target.value, moneda: MONEDA_POR_PAIS[e.target.value] || form.moneda })} style={inp}>
              <option>Argentina</option><option>Uruguay</option><option>Exterior</option>
            </select></div>
        </div>

        <div style={{ marginTop: 12 }}>
          <label style={lbl}>¿Qué le hiciste? *</label>
          <div style={{ display: 'flex', gap: 8 }}>
            {ACCIONES.map(a => (
              <button key={a} type="button" onClick={() => setForm({ ...form, accion: a })}
                style={{ border: form.accion === a ? '2px solid #007271' : '1.5px solid #E5E7EB', background: form.accion === a ? '#E6F2F1' : '#fff', color: form.accion === a ? '#005E5D' : '#374151', borderRadius: 8, padding: '8px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                {form.accion === a ? '● ' : '○ '}{a}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, marginTop: 12 }}>
          <div><label style={lbl}>Fecha del pago</label><input type="date" value={form.fecha_pago} onChange={e => setForm({ ...form, fecha_pago: e.target.value })} style={inp} /></div>
          <div><label style={lbl}>Monto</label><input type="number" value={form.monto} onChange={e => setForm({ ...form, monto: e.target.value })} placeholder="Opcional" style={inp} /></div>
          <div><label style={lbl}>Moneda</label>
            <select value={form.moneda} onChange={e => setForm({ ...form, moneda: e.target.value })} style={inp}>
              <option>ARS</option><option>UYU</option><option>USD</option>
            </select></div>
          <div><label style={lbl}>N° / ID del pago</label><input value={form.id_pago} onChange={e => setForm({ ...form, id_pago: e.target.value })} placeholder="Ej: ID de Mercado Pago" style={inp} /></div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 12, marginTop: 12 }}>
          <div>
            <label style={lbl}>Captura del comprobante</label>
            <input key={inputKey} type="file" accept="image/*,application/pdf" onChange={e => setArchivo(e.target.files?.[0] || null)} style={{ fontSize: 12 }} />
          </div>
          <div><label style={lbl}>Detalle</label><input value={form.detalle} onChange={e => setForm({ ...form, detalle: e.target.value })} placeholder="Ej: pagó la diferencia de online a presencial / 2 sesiones más" style={inp} /></div>
        </div>
        <p style={{ fontSize: 11, color: '#9CA3AF', marginTop: 6 }}>Subí la captura o poné el número/ID del pago (al menos uno de los dos).</p>

        {error && <p style={{ color: '#EF4444', fontSize: 13, marginTop: 8 }}>{error}</p>}
        <button onClick={crear} disabled={guardando} style={{ marginTop: 10, background: '#007271', color: '#fff', border: 'none', borderRadius: 8, padding: '10px 18px', fontSize: 14, fontWeight: 700, cursor: guardando ? 'not-allowed' : 'pointer', opacity: guardando ? 0.7 : 1 }}>
          {guardando ? 'Guardando...' : 'Cargar pago'}
        </button>
        {yo && <span style={{ fontSize: 11, color: '#9CA3AF', marginLeft: 10 }}>Se carga como {yo}</span>}
      </div>

      <div style={{ display: 'flex', gap: 6, marginBottom: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        {[...ESTADOS, 'Todos'].map(e => (
          <button key={e} onClick={() => setFiltro(e)} style={{ border: filtro === e ? '2px solid #264534' : '1.5px solid #E5E7EB', background: filtro === e ? '#264534' : '#fff', color: filtro === e ? '#fff' : '#374151', borderRadius: 8, padding: '6px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
            {e}{e !== 'Todos' ? ` (${cuenta(e)})` : ` (${rows.length})`}
          </button>
        ))}
        <button onClick={() => descargarTodos(filtradas)} disabled={descargando} style={{ marginLeft: 'auto', background: '#fff', color: '#007271', border: '1.5px solid #007271', borderRadius: 8, padding: '6px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
          {descargando ? 'Descargando...' : `⬇ Descargar comprobantes (${filtradas.filter(r => r.comprobante_path).length})`}
        </button>
      </div>

      {loading ? <p>Cargando...</p> : filtradas.length === 0 ? <p style={{ color: '#9CA3AF' }}>No hay pagos {filtro !== 'Todos' ? `en estado ${filtro.toLowerCase()}` : ''}.</p> : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: '#F9FAFB' }}>
                {['Fecha pago', 'Paciente', 'País', 'Qué se hizo', 'Monto', 'Comprobante', 'Cargado por', 'Estado', 'Nota de Admin', 'Acciones'].map(h => (
                  <th key={h} style={{ padding: '10px 12px', textAlign: 'left', fontWeight: 600, color: '#374151', borderBottom: '1px solid #E5E7EB', whiteSpace: 'nowrap' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtradas.map(r => (
                <tr key={r.id} style={{ borderBottom: '1px solid #F3F4F6', verticalAlign: 'top' }}>
                  <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>{fmtFecha(r.fecha_pago)}</td>
                  <td style={{ padding: '10px 12px' }}>
                    <div style={{ fontWeight: 600 }}>{r.paciente_nombre}</div>
                    {r.paciente_mail && <div style={{ fontSize: 11, color: '#6B7280' }}>{r.paciente_mail}</div>}
                  </td>
                  <td style={{ padding: '10px 12px' }}>{r.pais || '—'}</td>
                  <td style={{ padding: '10px 12px', maxWidth: 240 }}>
                    <div style={{ fontWeight: 600 }}>{r.accion}</div>
                    {r.detalle && <div style={{ fontSize: 11, color: '#6B7280', whiteSpace: 'pre-wrap' }}>{r.detalle}</div>}
                  </td>
                  <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>{r.monto != null ? `${fmtMonto(r.monto)} ${r.moneda || ''}` : '—'}</td>
                  <td style={{ padding: '10px 12px' }}>
                    {r.comprobante_path && <button onClick={() => verComprobante(r)} style={btn('#E6F2F1', '#005E5D')}>Ver captura</button>}
                    {r.id_pago && <div style={{ fontSize: 11, color: '#374151', marginTop: r.comprobante_path ? 4 : 0 }}>ID: <b>{r.id_pago}</b></div>}
                    {!r.comprobante_path && !r.id_pago && '—'}
                  </td>
                  <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                    {r.cargado_por || '—'}
                    <div style={{ fontSize: 10, color: '#9CA3AF' }}>{fmtFecha((r.created_at || '').slice(0, 10))}</div>
                  </td>
                  <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>
                    <span style={{ background: BADGE[r.estado]?.bg, color: BADGE[r.estado]?.color, borderRadius: 6, padding: '2px 8px', fontSize: 11, fontWeight: 600 }}>{r.estado === 'Confirmado' ? '✓ ' : ''}{r.estado}</span>
                    {r.revisado_por && r.estado !== 'Pendiente' && <div style={{ fontSize: 10, color: '#9CA3AF', marginTop: 3 }}>{r.revisado_por} · {fmtFecha((r.revisado_en || '').slice(0, 10))}</div>}
                  </td>
                  <td style={{ padding: '10px 12px' }}>
                    {puedeConfirmar
                      ? <input type="text" defaultValue={r.nota_admin || ''} key={r.id + (r.nota_admin || '')} onBlur={e => guardarNota(r, e.target.value.trim())} placeholder="Ej: no aparece en MP"
                          style={{ width: 170, border: '1px solid #E5E7EB', borderRadius: 6, padding: '4px 8px', fontSize: 12 }} />
                      : <span style={{ fontSize: 12, color: '#374151' }}>{r.nota_admin || '—'}</span>}
                  </td>
                  <td style={{ padding: '10px 12px' }}>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {puedeConfirmar && r.estado !== 'Confirmado' && <button onClick={() => cambiarEstado(r, 'Confirmado')} style={btn('#75B781')}>✓ Pago confirmado</button>}
                      {puedeConfirmar && r.estado === 'Pendiente' && <button onClick={() => cambiarEstado(r, 'No entró')} style={btn('#fff', '#B91C1C', '1px solid #FECACA')}>✗ No entró</button>}
                      {puedeConfirmar && r.estado !== 'Pendiente' && <button onClick={() => cambiarEstado(r, 'Pendiente')} style={btn('transparent', '#6B7280', '1px solid #E5E7EB')}>Volver a pendiente</button>}
                      {(puedeConfirmar || (r.estado === 'Pendiente' && r.cargado_por === yo)) && <button onClick={() => eliminar(r)} style={btn('transparent', '#EF4444', '1px solid #FECACA')}>Eliminar</button>}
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
