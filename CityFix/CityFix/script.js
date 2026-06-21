// Ligação ao Supabase
const db = window.supabase.createClient(
  'https://xkwnirbbhslazzogrmtz.supabase.co',
  'sb_publishable_Q6Yk-nikBnZkT8vr7K8uIQ_7IR7f1eI'
)

let reports = []
let filtro = 'all'
let isRegister = false
let mapa = null
let markersLayer = null
let posicao = null
let marcadorGeo = null
let geoPedida = false
let minhaPosicao = null
let escolherNoMapa = false
let adminTab = 'home'
let criarReportAtivo = false

const FILTROS = [
  { id: 'all', nome: 'Todos' },
  { id: 'red', nome: 'Graves' },
  { id: 'yellow', nome: 'Médios' },
  { id: 'green', nome: 'Resolvidos' }
]

// --- AUXILIARES ---

let msgTimeout = null

function mostrarMensagem(texto, tipo = 'sucesso') {
  let el = document.getElementById('msg-toast')
  if (!el) {
    el = document.createElement('div')
    el.id = 'msg-toast'
    document.body.appendChild(el)
  }
  el.textContent = texto
  el.className = 'msg-toast msg-' + tipo
  clearTimeout(msgTimeout)
  msgTimeout = setTimeout(() => el.classList.add('hidden'), 4000)
}

function prioridadeNome(p) {
  if (p === 'yellow') return 'Médio'
  if (p === 'green') return 'Resolvido'
  return 'Grave'
}

function getIcone(p) {
  const ficheiros = {
    red: 'img/icons/red.png',
    yellow: 'img/icons/yellow.png',
    green: 'img/icons/green.png'
  }
  const url = ficheiros[p] || ficheiros.red
  return L.icon({ iconUrl: url, iconSize: [36, 36], iconAnchor: [18, 36] })
}

function criarFiltros(id, funcao) {
  const el = document.getElementById(id)
  if (!el) return
  el.innerHTML = FILTROS.map(f =>
    `<button class="${filtro === f.id ? 'ativo' : ''}" onclick="${funcao}('${f.id}')">${f.nome}</button>`
  ).join('')
}

async function getRole() {
  const { data: { user } } = await db.auth.getUser()
  const { data } = await db.from('profiles').select('role').eq('id', user.id).single()
  return data?.role || 'user'
}

async function verificarSessao() {
  const { data: { session } } = await db.auth.getSession()
  if (!session) {
    window.location.href = 'index.html'
    return null
  }
  return session
}

async function redirecionarPorRole() {
  const role = await getRole()
  window.location.href = role === 'admin' ? 'admin.html' : 'user.html'
}

// --- LOGIN (index.html) ---

function toggleRegister() {
  isRegister = !isRegister
  document.getElementById('login-title').textContent = isRegister ? 'Criar conta' : 'Entrar'
  document.getElementById('login-btn').textContent = isRegister ? 'Criar conta' : 'Entrar'
  document.getElementById('login-toggle').textContent = isRegister ? 'Já tenho conta' : 'Criar conta nova'
  document.getElementById('login-error').textContent = ''
  document.getElementById('login-msg').textContent = ''
}

async function login() {
  const email = document.getElementById('login-email').value
  const password = document.getElementById('login-password').value
  const erro = document.getElementById('login-error')
  const msg = document.getElementById('login-msg')
  erro.textContent = ''
  msg.textContent = ''

  if (isRegister) {
    const { error } = await db.auth.signUp({ email, password })
    if (error) erro.textContent = error.message
    else msg.textContent = 'Conta criada! Verifica o teu email.'
  } else {
    const { error } = await db.auth.signInWithPassword({ email, password })
    if (error) erro.textContent = error.message
    else await redirecionarPorRole()
  }
}

async function logout() {
  await db.auth.signOut()
  window.location.href = 'index.html'
}

async function initLogin() {
  const { data: { session } } = await db.auth.getSession()
  if (session) await redirecionarPorRole()
}

// --- REPORTS ---

async function loadReports() {
  const { data, error } = await db.from('reports').select('*').order('created_at', { ascending: false })
  if (error) {
    console.error('Erro ao carregar reports:', error.message)
    return false
  }
  reports = data || []
  return true
}

function formatDate(d) {
  return new Date(d).toLocaleDateString('pt-PT', { day: '2-digit', month: 'short', year: 'numeric' })
}

function desenharLista() {
  const lista = document.getElementById('lista-reports')
  if (!lista) return
  const filtrados = reports.filter(r => filtro === 'all' || r.priority === filtro)

  if (filtrados.length === 0) {
    lista.innerHTML = '<p class="vazio">Nenhum report encontrado</p>'
    return
  }

  lista.innerHTML = filtrados.map(r => {
    const thumb = r.image_url
      ? `<div class="report-thumb"><img src="${r.image_url}" alt=""></div>`
      : `<div class="report-thumb report-sem-foto"><img src="img/icon.png" alt=""></div>`

    const data = r.created_at ? `<span class="report-date">${formatDate(r.created_at)}</span>` : ''

    return `
      <div class="report-card">
        ${thumb}
        <div class="report-body">
          <div class="report-top">
            <span class="report-title">${r.title}</span>
            <span class="dot dot-${r.priority}"></span>
          </div>
          <p class="report-desc">${r.description}</p>
          <p class="report-addr">${r.address || 'Sem morada'}</p>
          <div class="report-meta">
            <span class="badge badge-${r.priority}">${prioridadeNome(r.priority)}</span>
            ${data}
          </div>
        </div>
      </div>
    `
  }).join('')
}

// --- FOTO ---

function previewFoto() {
  const ficheiro = document.getElementById('foto').files[0]
  const preview = document.getElementById('foto-preview')
  const texto = document.getElementById('foto-texto')
  if (!ficheiro) return
  preview.src = URL.createObjectURL(ficheiro)
  preview.classList.remove('hidden')
  texto.classList.add('hidden')
}

function limparFoto() {
  const input = document.getElementById('foto')
  const preview = document.getElementById('foto-preview')
  const texto = document.getElementById('foto-texto')
  if (!input) return
  input.value = ''
  if (preview) { preview.src = ''; preview.classList.add('hidden') }
  if (texto) texto.classList.remove('hidden')
}

// --- MAPA ---

async function obterMorada(lat, lng) {
  const url = `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&zoom=18&accept-language=pt`
  const res = await fetch(url)
  const data = await res.json()
  const a = data.address || {}
  const rua = a.road || a.pedestrian || a.footway || ''
  const local = a.municipality || a.town || a.village || a.suburb || a.city_district || a.city || a.county || ''
  return [rua, local].filter(Boolean).join(', ') || `${lat.toFixed(4)}, ${lng.toFixed(4)}`
}

function centrarGeolocalizacao(callback) {
  const el = document.getElementById('minha-localizacao')
  if (!navigator.geolocation || !mapa) return

  navigator.geolocation.getCurrentPosition(async (pos) => {
    const lat = pos.coords.latitude
    const lng = pos.coords.longitude
    mapa.setView([lat, lng], 16)
    if (marcadorGeo) marcadorGeo.remove()
    marcadorGeo = L.circleMarker([lat, lng], {
      radius: 8, color: '#2563eb', fillColor: '#3b82f6', fillOpacity: 0.8
    }).addTo(mapa).bindPopup('Estás aqui')
    const morada = await obterMorada(lat, lng)
    minhaPosicao = { lat, lng, morada }
    if (el) el.textContent = `📍 Estás em: ${morada}`
    if (callback) callback()
  }, () => {
    if (el) el.textContent = 'Não foi possível obter a tua localização'
  }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 })
}

function mostrarConfirmacaoLocal() {
  const panel = document.getElementById('confirmar-local')
  if (!panel || !minhaPosicao) {
    alert('A obter a tua localização...')
    if (!geoPedida) centrarGeolocalizacao(mostrarConfirmacaoLocal)
    return
  }
  document.getElementById('confirmar-morada').textContent = minhaPosicao.morada
  panel.classList.remove('hidden')
  document.getElementById('mapa-dica')?.classList.add('hidden')
  document.getElementById('form-report').classList.add('hidden')
}
function confirmarLocalizacao() {
  posicao = { lat: minhaPosicao.lat, lng: minhaPosicao.lng }
  escolherNoMapa = false
  document.getElementById('morada').textContent = minhaPosicao.morada
  document.getElementById('confirmar-local').classList.add('hidden')
  document.getElementById('form-report').classList.remove('hidden')
  desenharMapa(document.body.dataset.pagina === 'admin')
}

function escolherOutroLocal() {
  posicao = null
  escolherNoMapa = true
  document.getElementById('confirmar-local').classList.add('hidden')
  document.getElementById('form-report').classList.add('hidden')
  const dica = document.getElementById('mapa-dica')
  if (dica) {
    dica.textContent = 'Clica no mapa onde está o problema'
    dica.classList.remove('hidden')
  }
}
//-----------------------------------------------------------------------------------------------------------------------------------------

function iniciarReport() {
  mostrarConfirmacaoLocal()
}

function resetReportForm() {
  posicao = null
  escolherNoMapa = false
  document.getElementById('titulo').value = ''
  document.getElementById('descricao').value = ''
  limparFoto()
  document.getElementById('form-report').classList.add('hidden')
  document.getElementById('confirmar-local')?.classList.add('hidden')
  const dica = document.getElementById('mapa-dica')
  if (dica) {
    dica.textContent = 'Reporta um problema na tua zona'
    dica.classList.remove('hidden')
  }
}

function desenharMapa(admin) {
  if (!document.getElementById('map')) return

  if (!mapa) {
    mapa = L.map('map').setView([39.5, -8], 6)
    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png').addTo(mapa)
    markersLayer = L.layerGroup().addTo(mapa)

    mapa.on('click', async (e) => {
      const isAdminPage = document.body.dataset.pagina === 'admin'
      if (isAdminPage && !criarReportAtivo) return
      if (!escolherNoMapa) return
      posicao = e.latlng
      escolherNoMapa = false
      document.getElementById('mapa-dica')?.classList.add('hidden')
      document.getElementById('form-report').classList.remove('hidden')
      document.getElementById('morada').textContent = 'A obter morada...'
      document.getElementById('morada').textContent = await obterMorada(e.latlng.lat, e.latlng.lng)
      desenharMapa(isAdminPage)
    })

    if (!geoPedida) {
      geoPedida = true
      centrarGeolocalizacao()
    }
  }

  setTimeout(() => mapa.invalidateSize(), 100)
  markersLayer.clearLayers()

  reports
    .filter(r => filtro === 'all' || r.priority === filtro)
    .forEach(r => {
      if (!r.latitude) return
      let popup = `<b>${r.title}</b><br>${r.description}`
      if (r.image_url) popup = `<img src="${r.image_url}" style="width:100%;margin-bottom:6px;border-radius:6px">${popup}`
      if (admin && r.priority !== 'green') {
        popup += `<br><button onclick="resolverReport('${r.id}')">Marcar resolvido</button>`
      }
      L.marker([r.latitude, r.longitude], { icon: getIcone(r.priority) }).bindPopup(popup).addTo(markersLayer)
    })

  if (posicao) {
    const prio = document.getElementById('prioridade')?.value || 'red'
    L.marker([posicao.lat, posicao.lng], { icon: getIcone(prio) }).addTo(markersLayer)
  }
}

async function enviarReport() {
  const titulo = document.getElementById('titulo').value.trim()
  const descricao = document.getElementById('descricao').value.trim()
  const prioridade = document.getElementById('prioridade').value
  const foto = document.getElementById('foto').files[0]
  const isAdmin = document.body.dataset.pagina === 'admin'

  if (!posicao) return alert('Confirma a tua localização ou escolhe no mapa.')
  if (!titulo) return alert('O título é obrigatório.')
  if (!descricao) return alert('A descrição é obrigatória.')

  let image_url = null
  if (foto) {
    const path = `reports/${Date.now()}.${foto.name.split('.').pop() || 'jpg'}`
    await db.storage.from('reports-images').upload(path, foto)
    image_url = db.storage.from('reports-images').getPublicUrl(path).data.publicUrl
  }

  const { data: { user } } = await db.auth.getUser()
  const prio = isAdmin ? prioridade : (prioridade === 'green' ? 'red' : prioridade)

  const { error } = await db.from('reports').insert([{
    title: titulo, description: descricao,
    latitude: posicao.lat, longitude: posicao.lng,
    address: document.getElementById('morada').textContent,
    priority: prio, status: prio === 'green' ? 'resolved' : 'pending',
    image_url, user_id: user.id
  }])

  if (error) {
    mostrarMensagem('Erro ao submeter: ' + error.message, 'erro')
    return
  }

  mostrarMensagem('Report submetido com sucesso', 'sucesso')

  resetReportForm()
  if (isAdmin) cancelarFormAdmin()
  else document.getElementById('btn-reportar')?.classList.remove('hidden')

  await loadReports()
  if (isAdmin) showPage('home')
  else desenharMapa(false)
}
//-----------------------------------------------------------------------------------------------------------------------------------------
async function resolverReport(id) {
  await db.from('reports').update({ priority: 'green', status: 'resolved' }).eq('id', id)
  await loadReports()
  showPage('home')
}

// --- UTILIZADOR (user.html) ---

function showPage(nome) {
  const isAdmin = document.body.dataset.pagina === 'admin'

  document.querySelectorAll('.page').forEach(p => p.classList.add('hidden'))
  document.getElementById('page-' + nome).classList.remove('hidden')
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.page === nome))

  if (isAdmin) {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === nome))
  }

  if (nome === 'home') {
    if (isAdmin) {
      criarReportAtivo = false
      resetReportForm()
      document.getElementById('btn-criar')?.classList.remove('hidden')
      criarFiltros('filtros-mapa', 'mudarFiltroAdmin')
      desenharMapa(true)
    } else {
      resetReportForm()
      criarFiltros('filtros-mapa', 'mudarFiltroMapa')
      desenharMapa(false)
    }
  }
  if (nome === 'reports') {
    if (isAdmin) {
      criarFiltros('filtros-lista', 'mudarFiltroLista')
      desenharListaAdmin()
    } else {
      criarFiltros('filtros-reports', 'mudarFiltroReports')
      desenharLista()
    }
  }
  if (nome === 'profile') carregarPerfil()
}

function mudarFiltroMapa(f) { filtro = f; criarFiltros('filtros-mapa', 'mudarFiltroMapa'); desenharMapa(false) }
function mudarFiltroReports(f) { filtro = f; criarFiltros('filtros-reports', 'mudarFiltroReports'); desenharLista() }

async function carregarPerfil() {
  const { data: { user } } = await db.auth.getUser()
  document.getElementById('perfil-email').textContent = user.email
  const { data } = await db.from('reports').select('status').eq('user_id', user.id)
  document.getElementById('stat-total').textContent = data?.length || 0
  document.getElementById('stat-pendentes').textContent = data?.filter(r => r.status === 'pending').length || 0
  document.getElementById('stat-resolvidos').textContent = data?.filter(r => r.status === 'resolved').length || 0
}

async function initUser() {
  if (!await verificarSessao()) return
  if (await getRole() === 'admin') { window.location.href = 'admin.html'; return }
  await loadReports()
  showPage('home')
}

// --- ADMIN (admin.html) ---

function mostrarFormAdmin() {
  criarReportAtivo = true
  document.getElementById('btn-criar').classList.add('hidden')
  desenharMapa(true)
  if (minhaPosicao) mostrarConfirmacaoLocal()
  else centrarGeolocalizacao(mostrarConfirmacaoLocal)
}

function cancelarFormAdmin() {
  criarReportAtivo = false
  resetReportForm()
  document.getElementById('btn-criar').classList.remove('hidden')
  desenharMapa(true)
}

function showAdminTab(tab) {
  adminTab = tab
  criarReportAtivo = false
  document.querySelectorAll('.page').forEach(p => p.classList.add('hidden'))
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tab))
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'))
  document.getElementById('tab-' + tab).classList.remove('hidden')

  if (tab === 'stats') desenharStats()
  if (tab === 'users') desenharUsers()
}

function mudarFiltroAdmin(f) { filtro = f; criarFiltros('filtros-mapa', 'mudarFiltroAdmin'); desenharMapa(true) }
function mudarFiltroLista(f) { filtro = f; criarFiltros('filtros-lista', 'mudarFiltroLista'); desenharListaAdmin() }

function desenharListaAdmin() {
  const lista = document.getElementById('lista-admin')
  const filtrados = reports.filter(r => filtro === 'all' || r.priority === filtro)
  if (filtrados.length === 0) { lista.innerHTML = '<p class="vazio">Nenhum report encontrado</p>'; return }

  lista.innerHTML = filtrados.map(r => `
    <div class="report-item">
      <div>
        <h3><img src="img/icons/${r.priority}.png" class="prio-icon" alt=""> ${r.title}</h3>
        <p>${r.description}</p>
        <p>${r.address || 'Sem morada'}</p>
      </div>
      <div class="acoes">
        <select onchange="mudarPrioridade('${r.id}', this.value)">
          <option value="red" ${r.priority === 'red' ? 'selected' : ''}>Grave</option>
          <option value="yellow" ${r.priority === 'yellow' ? 'selected' : ''}>Médio</option>
          <option value="green" ${r.priority === 'green' ? 'selected' : ''}>Resolvido</option>
        </select>
        <button class="btn-apagar" onclick="apagarReport('${r.id}')">Apagar</button>
      </div>
    </div>
  `).join('')
}

async function mudarPrioridade(id, p) {
  await db.from('reports').update({ priority: p, status: p === 'green' ? 'resolved' : 'pending' }).eq('id', id)
  await loadReports()
  desenharListaAdmin()
}

async function apagarReport(id) {
  if (!confirm('Apagar este report?')) return
  await db.from('reports').delete().eq('id', id)
  await loadReports()
  desenharListaAdmin()
}

function desenharStats() {
  const total = reports.length
  const graves = reports.filter(r => r.priority === 'red').length
  const medios = reports.filter(r => r.priority === 'yellow').length
  const resolvidos = reports.filter(r => r.priority === 'green').length
  const pct = total ? Math.round((resolvidos / total) * 100) : 0

  document.getElementById('stats-grid').innerHTML = `
    <div class="stat-box"><strong>${total}</strong><span>Total</span></div>
    <div class="stat-box"><strong>${graves}</strong><span>Graves</span></div>
    <div class="stat-box"><strong>${medios}</strong><span>Médios</span></div>
    <div class="stat-box"><strong>${resolvidos}</strong><span>Resolvidos</span></div>
    <div class="stat-bar"><p>Taxa de resolução: ${pct}%</p><div class="barra"><div style="width:${pct}%"></div></div></div>
  `
}

async function desenharUsers() {
  const lista = document.getElementById('lista-users')
  const { data } = await db.from('profiles').select('id, role')
  if (!data || data.length === 0) { lista.innerHTML = '<p class="vazio">Nenhum utilizador</p>'; return }

  let html = ''
  for (const u of data) {
    const { count } = await db.from('reports').select('*', { count: 'exact', head: true }).eq('user_id', u.id)
    html += `
      <div class="report-item">
        <div>
          <h3>${u.role === 'admin' ? 'Administrador' : 'Utilizador'}</h3>
          <p>${count || 0} reports</p>
          <p class="id-user">${u.id}</p>
        </div>
        ${u.role !== 'admin' ? `<button class="btn-apagar" onclick="apagarUser('${u.id}')">Apagar</button>` : '<span class="badge-admin">Admin</span>'}
      </div>
    `
  }
  lista.innerHTML = html
}

async function apagarUser(id) {
  if (!confirm('Apagar este utilizador e os seus reports?')) return
  await db.from('reports').delete().eq('user_id', id)
  await db.rpc('delete_user', { user_id: id })
  desenharUsers()
}

async function initAdmin() {
  if (!await verificarSessao()) return
  if (await getRole() !== 'admin') { window.location.href = 'user.html'; return }
  await loadReports()
  showPage('home')
}

// --- INICIAR ---

document.addEventListener('DOMContentLoaded', () => {
  const pagina = document.body.dataset.pagina
  if (pagina === 'login') initLogin()
  if (pagina === 'user') initUser()
  if (pagina === 'admin') initAdmin()
})

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {})
  })
}
