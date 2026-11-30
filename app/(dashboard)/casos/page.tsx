'use client'
import { useEffect, useState, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { supabase } from '../../../lib/supabase'
import { CasoCard, Caso } from '../../../components/CasoCard'
import { nombreDeUsuario, sectorDelUsuarioCerrado, casoCompeteAUsuario } from '../../../lib/sectores-usuario'

// Psicólogos desvinculados: se excluyen del listado de "psicólogos repetidos" aunque
// tengan casos históricos (no se borra nada de los casos, solo se oculta de este conteo)
const PSICOS_DESVINCULADOS = ['Agustina Echenique', 'Clara Aguirre De Ferrari', 'Evangelina Yoaquino', 'Manuela Bozoglian']
// Normaliza nombres para comparar sin importar mayúsculas, acentos ni espacios de más
const normNombre = (s: string) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
const PSICOS_DESVINCULADOS_NORM = PSICOS_DESVINCULADOS.map(normNombre)

const ord = (e: string) => ({'Nuevo':0,'En curso':1,'Cerrado':3} as Record<string,number>)[e] ?? 2

const SECTORES = ['Todos', 'CX', 'Admin', 'Talent', 'Admin+Talent', 'Business']

export default function Page() {
  return <Suspense fallback={<div style={{padding:24}}>Cargando...</div>}><PageInner /></Suspense>
}

function PageInner() {
  const [casos, setCasos] = useState<Caso[]>([])
  const [loading, setLoading] = useState(true)
  const [filtro, setFiltro] = useState<string>('Todos')
  const [busqueda, setBusqueda] = useState('')
  const [userEmail, setUserEmail] = useState<string | null>(null)
  const [idsActualizados, setIdsActualizados] = useState<string[] | null>(null)
  const searchParams = useSearchParams()
  const soloActualizados = searchParams.get('actualizados') === '1'

  async function load() {
    const { data } = await supabase.from('casos').select('*').order('created_at', {ascending: false})
    if (data) setCasos(data)
    setLoading(false)
  }

  useEffect(() => {
    load()
    supabase.auth.getSession().then(({ data: { session } }) => setUserEmail(session?.user?.email || ''))
  }, [])

  // Calcular casos donde participé y la última actualización la hizo otra persona (últimas 24h)
  useEffect(() => {
    if (!soloActualizados || userEmail === null) return
    const miNombre = nombreDeUsuario(userEmail)
    if (!miNombre) { setIdsActualizados([]); return }
    ;(async () => {
      const { data: mias } = await supabase.from('caso_actualizaciones').select('caso_id').eq('autor', miNombre)
      const casosComentados = (mias || []).map((m: any) => m.caso_id)
      // además de los casos donde ya comenté, cuentan los de mi sector aunque todavía no los haya tocado
      // (así a Flor/Isma les aparecen los casos nuevos de Business que crea José, no solo los que ya abrieron)
      const casosDeSector = casos.filter(c => casoCompeteAUsuario(userEmail, c.area)).map(c => c.id)
      const casosMios = Array.from(new Set([...casosComentados, ...casosDeSector]))
      if (casosMios.length === 0) { setIdsActualizados([]); return }
      const hace24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
      const { data: recientes } = await supabase.from('caso_actualizaciones')
        .select('caso_id, autor, created_at').in('caso_id', casosMios)
        .gte('created_at', hace24h).order('created_at', { ascending: true })
      if (!recientes || recientes.length === 0) { setIdsActualizados([]); return }
      const ultimoPorCaso: Record<string, string> = {}
      const fechaPorCaso: Record<string, string> = {}
      for (const a of recientes) { ultimoPorCaso[a.caso_id] = a.autor; fechaPorCaso[a.caso_id] = a.created_at }
      const ids = Object.entries(ultimoPorCaso).filter(([_, u]) => u !== miNombre).map(([id]) => id)
      // Descartar los ya vistos después de la última actualización
      const { data: vistas } = await supabase.from('caso_vistas').select('caso_id, visto_at').eq('user_email', (userEmail || '').toLowerCase()).in('caso_id', ids)
      const vistoPorCaso: Record<string, string> = {}
      for (const v of (vistas || [])) vistoPorCaso[v.caso_id] = v.visto_at
      const idsNoVistos = ids.filter(id => {
        const visto = vistoPorCaso[id]
        return !visto || new Date(visto).getTime() < new Date(fechaPorCaso[id]).getTime()
      })
      setIdsActualizados(idsNoVistos)
    })()
  }, [soloActualizados, userEmail, casos])

  const esperandoEmail = soloActualizados && (userEmail === null || idsActualizados === null)

  const base = soloActualizados ? casos.filter(c => (idsActualizados || []).includes(c.id) && c.estado !== 'Cerrado' && !sectorDelUsuarioCerrado(userEmail || '', c)) : casos

  // Psicólogos que aparecen en 3 o más casos (contando todos)
  const conteoPsi: Record<string, number> = {}
  for (const c of casos) {
    if (c.tipo_caso === 'Solicitar reseñas a los pacientes') continue
    const psi = (c.psi_nombre && c.psi_nombre.trim()) ? c.psi_nombre.trim() : null
    if (psi && !PSICOS_DESVINCULADOS_NORM.includes(normNombre(psi))) conteoPsi[psi] = (conteoPsi[psi] || 0) + 1
  }
  const psicosRepetidos = Object.entries(conteoPsi).filter(([_, n]) => n >= 3).sort((a, b) => b[1] - a[1])
  const porSector = filtro === 'Todos' ? base : base.filter(c => c.area === filtro || (filtro !== 'Admin+Talent' && (c.area || '').includes(filtro)))
  const q = busqueda.trim().toLowerCase()
  const filtrados = !q ? porSector : porSector.filter(c =>
    (c.pac_mail || '').toLowerCase().includes(q) ||
    (c.psi_mail || '').toLowerCase().includes(q) ||
    (c.pac_nombre || '').toLowerCase().includes(q) ||
    (c.psi_nombre || '').toLowerCase().includes(q) ||
    (c.nro_caso || '').toLowerCase().includes(q)
  )
  const conteoPorSector: Record<string, number> = { Todos: base.length }
  SECTORES.slice(1).forEach(s => { conteoPorSector[s] = base.filter(c => c.area === s || (s !== 'Admin+Talent' && (c.area || '').includes(s))).length })

  return (
    <div style={{padding: 24}}>
      <h1 style={{fontSize: 22, fontWeight: 700, color: '#264534', marginBottom: 14}}>
        {soloActualizados ? 'Casos actualizados (últimas 24h)' : 'Todos los casos'}
      </h1>

      {soloActualizados && (
        <a href="/casos" style={{ display:'inline-block', fontSize:12, color:'#007271', fontWeight:600, marginBottom:14, textDecoration:'none' }}>
          ← Ver todos los casos
        </a>
      )}

      {/* Alerta de psicólogos con 3+ casos */}
      {!soloActualizados && psicosRepetidos.length > 0 && (
        <div style={{ background: '#FEF2F2', border: '1.5px solid #FCA5A5', borderRadius: 10, padding: '12px 16px', marginBottom: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#B91C1C', marginBottom: 8 }}>⚠️ Psicólogos con varios casos</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {psicosRepetidos.map(([psi, n]) => (
              <button key={psi} onClick={() => setBusqueda(psi)}
                style={{ background: '#fff', border: '1px solid #FCA5A5', borderRadius: 999, padding: '5px 12px', fontSize: 12.5, cursor: 'pointer', color: '#991B1B', fontWeight: 600 }}>
                {psi} <span style={{ background: '#B91C1C', color: '#fff', borderRadius: 999, padding: '0 7px', fontSize: 11, marginLeft: 4 }}>{n}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Buscador por mail / nombre / nro de ticket */}
      <input
        value={busqueda}
        onChange={e => setBusqueda(e.target.value)}
        placeholder="🔍 Buscar por mail, nombre de paciente/psicólogo o N° de ticket..."
        style={{ width: '100%', maxWidth: 520, padding: '10px 14px', borderRadius: 8, border: '1.5px solid #E5E7EB', fontSize: 13, boxSizing: 'border-box', marginBottom: 16 }}
      />

      {/* Filtro por sector */}
      <div style={{ display: 'flex', gap: 6, marginBottom: 20, flexWrap: 'wrap' }}>
        {SECTORES.map(s => {
          const active = filtro === s
          const count = conteoPorSector[s] ?? 0
          return (
            <button key={s} onClick={() => setFiltro(s)}
              style={{
                padding: '6px 14px', borderRadius: 999, fontSize: 12, fontWeight: 600, cursor: 'pointer',
                border: active ? '1.5px solid #264534' : '1.5px solid #E5E7EB',
                background: active ? '#264534' : '#fff',
                color: active ? '#fff' : '#6B7280',
              }}>
              {s} <span style={{ opacity: 0.6, marginLeft: 4 }}>({count})</span>
            </button>
          )
        })}
      </div>

      {(loading || esperandoEmail) ? <p>Cargando...</p> : filtrados.length === 0
        ? <p style={{color:'#9CA3AF'}}>{soloActualizados ? 'No hay casos actualizados recientemente.' : `No hay casos ${filtro !== 'Todos' ? `en ${filtro}` : ''}.`}</p>
        : [...filtrados].sort((a,b) => {
            const diffEstado = ord(a.estado)-ord(b.estado)
            if (diffEstado !== 0) return diffEstado
            const ta = new Date(a.updated_at || a.created_at).getTime()
            const tb = new Date(b.updated_at || b.created_at).getTime()
            return tb - ta
          }).map(c =>
            <CasoCard key={c.id} caso={c} onUpdate={load} sector="todos" showDelete={true} />
          )
      }
    </div>
  )
}
