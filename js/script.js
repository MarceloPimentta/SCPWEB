/**
 * @file script.js
 * @description Lógica principal do frontend da aplicação SCPWeb.
 *              Gerencia a interface, comunicação com a API, manipulação de dados e interatividade.
 */

// ===================================================================================
// INICIALIZAÇÃO E VARIÁVEIS GLOBAIS
// ===================================================================================

/**
 * Variáveis globais para armazenar o estado da aplicação, evitando múltiplas buscas ao servidor.
 */
let todasPropostas = []; // Cache local de todas as propostas do usuário logado.
let dadosContratosGlobais = null; // Cache dos dados de contratos para geração de relatórios.
let dadosProducaoGlobais = []; // Cache dos dados de produção para relatórios.
let dadosEquipeGlobais = []; // Cache dos dados da equipe para relatórios.
let propostasChartInstance = null; // Instância do gráfico do dashboard para atualizações.
let currentPropostaNumero = null; // Número da proposta atualmente em visualização.
let currentPropostaStatus = ''; // Status da proposta atualmente em visualização.
let modoEdicaoProposta = false; // Flag para indicar se o formulário está em modo de edição.
let numeroPropostaEdicao = null; // Número da proposta em edição.
let documentosNovaProposta = []; // Array de arquivos para upload em uma nova proposta.
let streamCamera = null; // Stream da webcam para captura de foto.
let qtdeMensagensAtual = 0; // Contador para o polling do chat.

const CURRENT_USER_KEY = 'currentUser'; // Chave do localStorage para os dados do usuário.

// ===================================================================================
// COMUNICAÇÃO EM TEMPO REAL (WEBSOCKETS & POLLING)
// ===================================================================================

/**
 * Inicializa a conexão com o servidor WebSocket (Socket.io).
 */
const socket = io('http://localhost:3000');

/**
 * Ao conectar, envia o ID do usuário para o servidor para entrar em uma "sala" de notificações pessoais.
 */
socket.on('connect', () => {
    const currentUser = JSON.parse(localStorage.getItem(CURRENT_USER_KEY));
    if (currentUser) socket.emit('join_user', currentUser.id);
});

/**
 * Listener para o evento 'nova_mensagem'.
 * Se o usuário estiver com a proposta correspondente aberta, o chat é atualizado em tempo real.
 */
socket.on('nova_mensagem', (data) => {
    if (currentPropostaNumero == data.numeroProposta) {
        carregarChat(currentPropostaNumero);
    }
});

/**
 * Listener para o evento 'atualizar_notificacoes'.
 * Força uma nova busca de dados do dashboard para atualizar os contadores de mensagens não lidas.
 */
socket.on('atualizar_notificacoes', () => {
    const currentUser = JSON.parse(localStorage.getItem(CURRENT_USER_KEY));
    if (currentUser) carregarDashboard(currentUser.id);
});

/**
 * Polling de Propostas (Fallback para atualizações via banco de dados direto).
 * Verifica a cada 5 segundos se houve alguma alteração nas propostas do usuário.
 * Útil para cenários de teste onde o WebSocket não é notificado.
 */
setInterval(() => {
    const currentUser = JSON.parse(localStorage.getItem(CURRENT_USER_KEY));
    if (!currentUser) return;

    fetch(`http://localhost:3000/api/propostas/${currentUser.id}?t=${new Date().getTime()}`)
        .then(res => res.json())
        .then(data => {
            if (!Array.isArray(data)) return;
            
            let atualizou = false;
            let totalUnread = 0;
            
            if (!todasPropostas || todasPropostas.length !== data.length) atualizou = true;
            
            data.forEach((novaProp) => {
                if (novaProp.MsgNaoLidas > 0) totalUnread++;
                const propAntiga = todasPropostas?.find(p => p.Numero === novaProp.Numero);
                if (!propAntiga) atualizou = true;
                else if (propAntiga.MsgNaoLidas !== novaProp.MsgNaoLidas) atualizou = true;
                else if (propAntiga.NomStatus !== novaProp.NomStatus) atualizou = true;
            });

            // Atualiza o contador de notificações no menu principal.
            const badgeMenu = document.getElementById('badge-menu-msg');
            if (badgeMenu) {
                if (totalUnread > 0) {
                    badgeMenu.innerText = totalUnread;
                    badgeMenu.classList.remove('d-none');
                } else {
                    badgeMenu.classList.add('d-none');
                }
            }

            if (atualizou) {
                todasPropostas = data;
                if (document.getElementById('dashboard-view').classList.contains('is-active')) {
                    atualizarDashboard(document.getElementById('periodo-filtro').value);
                    renderAtividadeRecente(document.getElementById('busca-atividade').value);
                }
                if (document.getElementById('propostas-view').classList.contains('is-active')) {
                    renderTabelaPropostas();
                }
            }
        }).catch(err => console.error('Erro no Polling:', err));
}, 5000);

/**
 * Polling do Chat.
 * Verifica a cada 3 segundos se há novas mensagens no chat da proposta aberta.
 * Garante que mensagens inseridas diretamente no banco de dados apareçam na tela.
 */
setInterval(() => {
    if (currentPropostaNumero && document.getElementById('detalhe-proposta-view').classList.contains('is-active')) {
        fetch(`http://localhost:3000/api/propostas/${currentPropostaNumero}/chat?t=${new Date().getTime()}`)
            .then(res => res.json())
            .then(chat => { 
                if (Array.isArray(chat) && chat.length > qtdeMensagensAtual) carregarChat(currentPropostaNumero); 
            }).catch(err => console.error('Erro no Chat:', err));
    }
}, 3000);

// ===================================================================================
// GERENCIAMENTO DE NAVEGAÇÃO E UI (INTERFACE DO USUÁRIO)
// ===================================================================================

/**
 * Gerencia a navegação entre as diferentes "telas" (views) da aplicação.
 * Esconde a view ativa e exibe a view solicitada, atualizando o menu.
 * @param {string} viewId O ID da view a ser exibida (ex: 'dashboard', 'propostas').
 */
function showView(viewId) {
    const currentActiveView = document.querySelector('.view.is-active');
    if (currentActiveView) {
        currentActiveView.classList.remove('is-active');
    }

    const targetView = document.getElementById(viewId + '-view');
    if (targetView) {
        targetView.classList.add('is-active');
    } else {
        console.error(`A view com o ID '${viewId}-view' não foi encontrada.`);
    }

    document.querySelectorAll('.nav-link').forEach(link => {
        link.classList.remove('active');
    });
    const activeLink = document.querySelector(`a[onclick="showView('${viewId}')"]`);
    if (activeLink) {
        activeLink.classList.add('active');
    }
}

/**
 * Retorna as classes CSS do Bootstrap para um badge de status.
 * @param {string} statusName O nome do status (ex: "APROVADA").
 * @returns {string[]} Um array com as classes CSS correspondentes.
 */
function getBadgeClasses(statusName) {
    const status = statusName ? statusName.toUpperCase() : '';
    const statusClasses = {
        'AGUARDANDO': ['bg-secondary'],
        'EM ANALISE': ['bg-primary'],
        'EM ANÁLISE': ['bg-primary'],
        'PENDENTE': ['bg-warning', 'text-dark'],
        'RETORNO': ['bg-info', 'text-dark'],
        'APROVADA': ['bg-success'],
        'APROVADA (DEFERIDA)': ['bg-success'],
        'DEFERIDA': ['bg-success'],
        'CANCELADA': ['bg-danger']
    };
    return statusClasses[status] || ['bg-light', 'text-dark', 'border'];
}

// ===================================================================================
// TELA DE DETALHES DA PROPOSTA
// ===================================================================================

/**
 * Exibe a tela de detalhes da proposta e carrega seus dados (histórico, documentos, chat).
 * @param {string} numero - Número da proposta.
 * @param {string} cliente - Nome do cliente.
 * @param {string} cpf - CPF do cliente.
 * @param {string} valor - Valor da proposta formatado.
 * @param {string} status - Status atual da proposta.
 * @param {string} dataEnvio - Data de envio da proposta formatada.
 */
async function showDetail(numero, cliente, cpf, valor, status, dataEnvio) {
    currentPropostaNumero = numero;
    currentPropostaStatus = status;
    
    document.getElementById('detalhe-titulo').innerText = `Proposta #${numero} - ${cliente}`;
    document.getElementById('detalhe-cliente').innerText = cliente;
    document.getElementById('detalhe-cpf').innerText = cpf;
    document.getElementById('detalhe-valor').innerText = valor;
    document.getElementById('detalhe-data').innerText = dataEnvio;
    
    // Atualiza o badge de status com a cor correta.
    const statusBadge = document.getElementById('detalhe-status');
    statusBadge.innerText = status;
    statusBadge.className = 'badge';
    const classesToAdd = getBadgeClasses(status);
    statusBadge.classList.add(...classesToAdd);

    // Controla a visibilidade dos botões de ação com base no status.
    const btnDesistir = document.getElementById('btn-desistir-proposta');
    const btnEditar = document.getElementById('btn-editar-proposta');
    if (btnDesistir) {
        const statusUpper = status.toUpperCase();
        if (statusUpper.includes('CANCELADA') || statusUpper.includes('APROVADA') || statusUpper.includes('DEFERIDA')) {
            btnDesistir.classList.add('d-none');
            btnEditar.classList.add('d-none');
        } else { 
            btnDesistir.classList.remove('d-none');
            btnEditar.classList.remove('d-none');
        }
    }

    showView('detalhe-proposta');

    socket.emit('join_proposta', numero); // Entra na sala de chat via WebSocket.

    carregarHistorico(numero);
    carregarDocumentos(numero, status);
    carregarChat(numero);
}

/**
 * Carrega e renderiza o histórico de status de uma proposta.
 * @param {string} numero - O número da proposta.
 */
async function carregarHistorico(numero) {
    const lista = document.getElementById('detalhe-historico-lista');
    lista.innerHTML = '<li class="text-muted small">Carregando histórico...</li>';
    try {
        const res = await fetch(`http://localhost:3000/api/propostas/${numero}/historico`);
        const historico = await res.json();
        lista.innerHTML = '';
        if (historico.length === 0) {
            lista.innerHTML = '<li class="text-muted small">Nenhum histórico registrado.</li>';
            return;
        }
        historico.forEach(h => {
            const dataFmt = new Date(h.Data).toLocaleDateString('pt-BR', {timeZone: 'UTC'});
            lista.innerHTML += `<li><small class="text-muted">${dataFmt} - ${h.Hora}:</small> Status alterado para <strong>${h.NomStatus}</strong> por "${h.Usuario}"</li>`;
        });
    } catch(e) { lista.innerHTML = '<li class="text-danger small">Erro ao carregar histórico.</li>'; }
}

/**
 * Carrega e renderiza a lista de documentos de uma proposta.
 * @param {string} numero - O número da proposta.
 * @param {string} status - O status atual da proposta para controlar a UI.
 */
async function carregarDocumentos(numero, status) {
    const lista = document.getElementById('detalhe-documentos-lista');
    lista.innerHTML = '<li class="list-group-item text-muted small border-0 px-0">Carregando documentos...</li>';
    
    const isAprovada = status && (status.toUpperCase().includes('APROVADA') || status.toUpperCase().includes('DEFERIDA'));
    const addContainer = document.getElementById('container-add-doc-detalhe');
    if (addContainer) {
        if (isAprovada) addContainer.classList.add('d-none');
        else addContainer.classList.remove('d-none');
    }

    try {
        const res = await fetch(`http://localhost:3000/api/propostas/${numero}/documentos`);
        const docs = await res.json();
        lista.innerHTML = '';
        if (docs.length === 0) {
            lista.innerHTML = '<li class="list-group-item text-muted small border-0 px-0">Nenhum documento anexado.</li>';
            return;
        }
        docs.forEach(d => {
            const colorClass = d.Status === 'Pendente' ? 'text-danger' : 'text-primary';
            const btnExcluir = !isAprovada ? `<button class="btn btn-sm text-danger p-0 ms-2" onclick="excluirDocumentoDetalhe(${d.ID})" title="Excluir Arquivo"><i class="bi bi-trash"></i></button>` : '';
            
            lista.innerHTML += `
                <li class="list-group-item px-0 d-flex justify-content-between align-items-center border-0 border-bottom">
                    <a href="http://localhost:3000/api/documentos/${d.ID}/download" target="_blank" class="text-decoration-none ${colorClass} text-truncate pe-2"><i class="bi bi-file-earmark-pdf"></i> ${d.NomeArquivo} ${d.Status === 'Pendente' ? '(Pendente)' : ''}</a>
                    ${btnExcluir}
                </li>`;
        });
    } catch(e) { lista.innerHTML = '<li class="text-danger small">Erro ao carregar documentos.</li>'; }
}

/**
 * Faz o upload de um novo documento para a proposta que está sendo visualizada.
 * @param {Event} event - O evento do input de arquivo.
 */
async function uploadDocumentoDetalhe(event) {
    const file = event.target.files[0];
    if (!file || !currentPropostaNumero) return;
    
    event.target.disabled = true;
    try {
        const base64completo = await fileToBase64(file);
        const conteudoBase64 = base64completo.split(',')[1];
        
        const payload = { 
            nome: file.name,
            conteudoBase64: conteudoBase64
        };
        const res = await fetch(`http://localhost:3000/api/propostas/${currentPropostaNumero}/documentos`, {
            method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)
        });
        const data = await res.json();
        
        if (!res.ok || !data.sucesso) {
            alert('Erro do banco de dados: ' + (data.erro || 'Falha desconhecida ao salvar'));
            return;
        }
        
        event.target.value = '';
        carregarDocumentos(currentPropostaNumero, currentPropostaStatus);
    } catch(e) { alert('Erro de rede ao enviar documento. Servidor offline?'); } 
    finally { event.target.disabled = false; }
}

/**
 * Exclui um documento de uma proposta.
 * @param {number} idDoc - O ID do documento a ser excluído.
 */
async function excluirDocumentoDetalhe(idDoc) {
    if(!confirm('Tem certeza que deseja excluir este documento permanentemente?')) return;
    
    try {
        await fetch(`http://localhost:3000/api/documentos/${idDoc}`, { method: 'DELETE' });
        carregarDocumentos(currentPropostaNumero, currentPropostaStatus); // Recarrega a lista
    } catch(e) { alert('Erro ao excluir documento.'); }
}

/**
 * Carrega e renderiza as mensagens do chat de uma proposta.
 * @param {string} numero - O número da proposta.
 */
async function carregarChat(numero) {
    const container = document.getElementById('detalhe-chat-mensagens');
    container.innerHTML = '<div class="text-center text-muted small mt-3">Carregando mensagens...</div>';
    try {
        const res = await fetch(`http://localhost:3000/api/propostas/${numero}/chat`);
        const chat = await res.json();
        
        qtdeMensagensAtual = chat.length; // Atualiza o contador para o polling.
        container.innerHTML = '';
        
        const currentUser = JSON.parse(localStorage.getItem('currentUser'));

        if (chat.length === 0) {
            container.innerHTML = '<div class="text-center text-muted small mt-3">Nenhuma mensagem neste chat.</div>';
            return;
        }

        chat.forEach(msg => {
            const isMe = msg.CodOrigem == currentUser.id; 
            const dataFmt = new Date(msg.Data).toLocaleDateString('pt-BR', {timeZone: 'UTC'});
            
            container.innerHTML += `
                <div class="chat-message ${isMe ? 'me' : 'other'}">
                    <div class="message-bubble">
                        ${!isMe ? `<strong>${msg.NomOrigem}:</strong><br>` : ''}
                        ${msg.mensagem}
                    </div>
                    <div class="message-time">${dataFmt} - ${msg.Hora}</div>
                </div>
            `;
        });
        container.scrollTop = container.scrollHeight;

        // Notifica o servidor que as mensagens foram lidas.
        fetch(`http://localhost:3000/api/propostas/${numero}/chat/ler`, { method: 'PUT' })
            .then(() => {
                const currentUser = JSON.parse(localStorage.getItem(CURRENT_USER_KEY));
                if (currentUser) carregarDashboard(currentUser.id); // Atualiza o dashboard em segundo plano.
            });
    } catch(e) { container.innerHTML = '<div class="text-center text-danger small mt-3">Erro ao carregar chat.</div>'; }
}

// ===================================================================================
// AUTENTICAÇÃO E INICIALIZAÇÃO DA PÁGINA
// ===================================================================================

/**
 * Evento disparado quando o DOM está completamente carregado.
 * Verifica a autenticação do usuário e inicializa a aplicação.
 */
document.addEventListener('DOMContentLoaded', function() {
    let currentUser = null;
    try {
        const storedUser = localStorage.getItem(CURRENT_USER_KEY);
        if (storedUser) {
            currentUser = JSON.parse(storedUser);
        }
    } catch (error) {
        console.error('Erro ao ler dados do usuário do localStorage:', error);
        localStorage.removeItem(CURRENT_USER_KEY);
    }

    if (!currentUser) {
        window.location.href = 'login.html';
        return;
    }

    const navLinks = document.querySelectorAll('.navbar-brand, .navbar-collapse .nav-link:not(.dropdown-toggle), .navbar-collapse .dropdown-item');
    const navbarCollapse = document.getElementById('navbarNav');
    if (navbarCollapse) {
        navLinks.forEach(link => {
            link.addEventListener('click', () => {
                if (navbarCollapse.classList.contains('show')) {
                    const bsCollapse = bootstrap.Collapse.getInstance(navbarCollapse) || new bootstrap.Collapse(navbarCollapse, { toggle: false });
                    bsCollapse.hide();
                }
            });
        });
    }

    document.getElementById('userName').innerText = currentUser.name;
    document.getElementById('dashboard-greeting').innerText = `Olá, ${currentUser.name}!`;

    // Controla a visibilidade de elementos com base no perfil do usuário.
    if (currentUser.role === 'CORRETOR') {
        document.getElementById('team-view-link').style.display = 'block';
        document.getElementById('col-ranking').classList.remove('d-none');
        document.getElementById('col-grafico').classList.remove('mx-auto');
        carregarRanking(currentUser.codGrupo);
        carregarEquipe();
    }

    showView('dashboard');
    carregarDashboard(currentUser.id);
});

/**
 * Realiza o logout do usuário, limpando o localStorage e redirecionando para a tela de login.
 */
function logout() {
    localStorage.removeItem(CURRENT_USER_KEY);
    window.location.href = 'login.html';
}

// ===================================================================================
// TELA DO DASHBOARD (KPIs, GRÁFICOS, ATIVIDADE RECENTE)
// ===================================================================================

/**
 * Variável para controlar o filtro de status ao clicar nos cards de KPI.
 */
let currentStatusFilter = ''; // Variável para controlar o filtro ao clicar nos KPIs

/**
 * Filtra a lista de "Atividade Recente" com base no status de um KPI clicado.
 * @param {string} status - O status a ser filtrado (ex: 'PENDENTE').
 * @param {string} idElemento - O ID do elemento do card de KPI que foi clicado.
 */
function filtrarAtividadePorStatus(status, idElemento) {
    currentStatusFilter = currentStatusFilter === status ? '' : status;
    
    const cards = document.querySelectorAll('#dashboard-view .kpi-card');
    cards.forEach(c => {
        if (currentStatusFilter === '' || c.querySelector(`#${idElemento}`) || c.querySelector('#kpi-comissao')) {
            c.style.opacity = '1';
        } else {
            c.style.opacity = '0.5';
        }
    });
    
    filtrarAtividadeRecente();
}

/**
 * Limpa todos os filtros aplicados na seção "Atividade Recente".
 */
function limparFiltroAtividade() {
    currentStatusFilter = '';
    
    const cards = document.querySelectorAll('#dashboard-view .kpi-card');
    cards.forEach(c => c.style.opacity = '1');

    const inputBusca = document.getElementById('busca-atividade');
    if (inputBusca) inputBusca.value = '';

    renderAtividadeRecente();
}

/**
 * Carrega e renderiza o ranking "Top 3 da Equipe" para o líder.
 * @param {number} codGrupo - O código do grupo/equipe.
 */
async function carregarRanking(codGrupo) {
    try {
        const res = await fetch(`http://localhost:3000/api/ranking/${codGrupo}`);
        const ranking = await res.json();
        
        const lista = document.getElementById('lista-ranking');
        if (!lista) return;
        lista.innerHTML = '';
        
        if (ranking.length === 0 || ranking[0].TotalVendido === null) {
            lista.innerHTML = '<li class="list-group-item text-muted text-center py-4">Sem dados da equipe neste mês.</li>';
            return;
        }

        const medalhas = [
            '<i class="bi bi-1-circle-fill text-warning"></i>', 
            '<i class="bi bi-2-circle-fill text-secondary"></i>', 
            '<i class="bi bi-3-circle-fill" style="color: #cd7f32 !important;"></i>'
        ];
        
        ranking.forEach((r, index) => {
            const valorFmt = `R$ ${parseFloat(r.TotalVendido || 0).toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
            lista.innerHTML += `
                <li class="list-group-item d-flex justify-content-between align-items-center py-3">
                    <div>
                        <span class="fs-5 me-2">${medalhas[index] || ''}</span>
                        <strong>${r.NomCorretor}</strong>
                        <div class="small text-muted ms-4">${r.QtdAprovadas} aprovada(s)</div>
                    </div>
                    <span class="badge bg-success rounded-pill px-3">${valorFmt}</span>
                </li>
            `;
        });
    } catch(e) { console.error('Erro ranking', e); }
}

/**
 * Função principal que carrega os dados iniciais do dashboard.
 * Busca todas as propostas do usuário e dispara a renderização dos componentes.
 * @param {number} codCorretor - O código do corretor logado.
 */
async function carregarDashboard(codCorretor) {
    try {
        const res = await fetch(`http://localhost:3000/api/propostas/${codCorretor}`);
        todasPropostas = await res.json();

        const periodoFiltro = document.getElementById('periodo-filtro').value;
        atualizarDashboard(periodoFiltro);

        renderAtividadeRecente();
        renderTabelaPropostas();
    } catch(e) { console.error('Erro ao carregar dashboard do banco:', e); }
}

/**
 * Filtra as propostas em memória com base no período selecionado (mês, ano, etc.)
 * e recalcula e atualiza os KPIs e o gráfico do dashboard.
 * @param {string} periodo - O período selecionado no filtro (ex: 'mesAtual').
 */
function atualizarDashboard(periodo) {
    if (!todasPropostas || todasPropostas.length === 0) return;

    let aguardando = 0, analise = 0, pendente = 0, retorno = 0, aprovadas = 0, canceladas = 0, comissaoTotal = 0, totalFiltro = 0;
    const hoje = new Date();
    
    const seteDiasAtras = new Date();
    seteDiasAtras.setDate(hoje.getDate() - 7);

    const propostasFiltradas = todasPropostas.filter(p => {
        if (!p.DtProposta) return false;
        const dataProp = new Date(p.DtProposta); // Cria objeto de data com base no banco
        
        if (periodo === 'mesAtual') {
            return dataProp.getUTCMonth() === hoje.getMonth() && dataProp.getUTCFullYear() === hoje.getFullYear();
        } else if (periodo === 'ultimos7dias') {
            return dataProp >= seteDiasAtras;
        } else if (periodo === 'ano') {
            return dataProp.getUTCFullYear() === hoje.getFullYear();
        }
        return true;
    });

    totalFiltro = propostasFiltradas.length;

    propostasFiltradas.forEach(p => {
        const status = p.NomStatus ? p.NomStatus.toUpperCase() : '';
        if (status.includes('AGUARDANDO')) aguardando++;
        else if (status.includes('ANALISE') || status.includes('ANÁLISE')) analise++;
        else if (status.includes('PENDENTE')) pendente++;
        else if (status.includes('RETORNO')) retorno++;
        else if (status.includes('APROVADA') || status.includes('DEFERIDA')) {
            aprovadas++;
            const taxa = p.TaxaComissao !== undefined ? (parseFloat(p.TaxaComissao) / 100) : 0.05;
            comissaoTotal += (parseFloat(p.ValorProposta || 0) * taxa);
        }
        else if (status.includes('CANCELADA')) canceladas++;
    });

    let totalUnreadGlobal = 0;
    todasPropostas.forEach(p => {
        if (p.MsgNaoLidas > 0) totalUnreadGlobal++;
    });

    const badgeMenu = document.getElementById('badge-menu-msg');
    if (badgeMenu) {
        if (totalUnreadGlobal > 0) {
            badgeMenu.innerText = totalUnreadGlobal;
            badgeMenu.classList.remove('d-none');
        } else {
            badgeMenu.classList.add('d-none');
        }
    }

    if (document.getElementById('kpi-conversao-container')) {
        const container = document.getElementById('kpi-conversao-container');
        const bar = document.getElementById('kpi-conversao-bar');
        const text = document.getElementById('kpi-conversao-text');
        
        if (totalFiltro > 0) {
            container.classList.remove('d-none');
            const taxa = Math.round((aprovadas / totalFiltro) * 100);
            bar.style.width = `${taxa}%`;
            text.innerText = `${taxa}%`;
        } else {
            container.classList.add('d-none');
        }
    }

    const totalPendencias = pendente + retorno;
    const alertaAcao = document.getElementById('alertas-acao-necessaria');
    if (alertaAcao && totalPendencias > 0) {
        alertaAcao.classList.remove('d-none');
        document.getElementById('texto-acao-necessaria').innerText = `Você possui ${totalPendencias} proposta(s) com pendência ou retorno. Verifique-as para não perder a venda.`;
    } else if (alertaAcao) {
        alertaAcao.classList.add('d-none');
    }

    if (document.getElementById('kpi-aguardando')) document.getElementById('kpi-aguardando').innerText = aguardando;
    if (document.getElementById('kpi-analise')) document.getElementById('kpi-analise').innerText = analise;
    if (document.getElementById('kpi-pendente')) document.getElementById('kpi-pendente').innerText = pendente;
    if (document.getElementById('kpi-retorno')) document.getElementById('kpi-retorno').innerText = retorno;
    if (document.getElementById('kpi-canceladas')) document.getElementById('kpi-canceladas').innerText = canceladas;
    if (document.getElementById('kpi-aprovadas')) document.getElementById('kpi-aprovadas').innerText = aprovadas;
    if (document.getElementById('kpi-comissao')) {
        document.getElementById('kpi-comissao').innerText = `R$ ${comissaoTotal.toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
    }

    renderPropostasChart([aguardando, analise, pendente, retorno, aprovadas, canceladas]);
}

/**
 * Renderiza a lista de "Atividade Recente" no dashboard.
 * Aplica filtros de texto e de status (KPI) se estiverem ativos.
 * @param {string} [termoBusca=''] - O texto a ser buscado no nome, CPF ou data.
 */
function renderAtividadeRecente(termoBusca = '') {
    const listaAtividades = document.getElementById('lista-atividade-recente');
    if (!listaAtividades) return;
    
    listaAtividades.innerHTML = '';
    termoBusca = termoBusca.toLowerCase().trim();

    const propostasOrdenadas = [...todasPropostas].sort((a, b) => {
        const numA = parseInt(a.Numero) || 0;
        const numB = parseInt(b.Numero) || 0;
        return numB - numA;
    });

    let exibidos = 0;

    propostasOrdenadas.forEach((p) => {
        const nome = p.NomAssociado ? p.NomAssociado.toLowerCase() : '';
        const cpf = p.CpfAssociado ? p.CpfAssociado.replace(/\D/g, '') : '';
        const dataFormatada = p.DtProposta ? new Date(p.DtProposta).toLocaleDateString('pt-BR', {timeZone: 'UTC'}) : '';
        
        const termoBuscaNumeros = termoBusca.replace(/\D/g, '');
        const matchNome = nome.includes(termoBusca);
        const matchData = dataFormatada.includes(termoBusca);
        const matchCpf = termoBuscaNumeros !== '' && cpf.includes(termoBuscaNumeros);

        let matchStatus = true;
        const statusUpper = p.NomStatus ? p.NomStatus.toUpperCase() : '';
        if (currentStatusFilter) {
            if (currentStatusFilter === 'ANALISE') matchStatus = statusUpper.includes('ANALISE') || statusUpper.includes('ANÁLISE');
            else if (currentStatusFilter === 'APROVADA') matchStatus = statusUpper.includes('APROVADA') || statusUpper.includes('DEFERIDA');
            else matchStatus = statusUpper.includes(currentStatusFilter);
        }

        const matchFiltro = (termoBusca === '' || matchNome || matchData || matchCpf) && matchStatus;

        if (matchFiltro) {
            if (termoBusca === '' && exibidos >= 5) return;

            const badgeClasses = getBadgeClasses(p.NomStatus).join(' ');
            const valorFmt = `R$ ${parseFloat(p.ValorProposta || 0).toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
            const nomeSafe = p.NomAssociado ? p.NomAssociado.replace(/'/g, "\\'") : '';
            const iconeNaoLida = p.MsgNaoLidas > 0 ? `<span class="badge bg-danger rounded-pill ms-2 pulse-anim"><i class="bi bi-envelope-fill me-1"></i>Nova Mensagem</span>` : '';

            listaAtividades.innerHTML += `
                <a href="#" onclick="showDetail('${p.Numero || ''}', '${nomeSafe}', '${p.CpfAssociado || ''}', '${valorFmt}', '${p.NomStatus}', '${dataFormatada}')" class="list-group-item list-group-item-action d-flex justify-content-between align-items-center">
                    <div><i class="bi bi-file-earmark-text text-secondary me-2"></i>Proposta #${p.Numero || ''} ${iconeNaoLida} - "${p.NomAssociado}" - <span class="badge ${badgeClasses}">${p.NomStatus}</span></div>
                    <small>${dataFormatada}</small>
                </a>
            `;
            exibidos++;
        }
    });

    if (exibidos === 0) {
        listaAtividades.innerHTML = `<div class="list-group-item text-center text-muted py-4">Nenhuma atividade encontrada.</div>`;
    }
}

/**
 * Função de gatilho para o evento 'onkeyup' do campo de busca da Atividade Recente.
 * Chama a função de renderização com o novo termo de busca.
 */
function filtrarAtividadeRecente() {
    const termo = document.getElementById('busca-atividade').value;
    renderAtividadeRecente(termo);
}

/**
 * Renderiza ou atualiza o gráfico de rosca (doughnut) do dashboard.
 * @param {number[]} chartValues - Array com os totais de cada status para o gráfico.
 */
function renderPropostasChart(chartValues) {
    const ctx = document.getElementById('propostasChart');
    if (!ctx) return;

    if (propostasChartInstance) {
        propostasChartInstance.data.datasets[0].data = chartValues;
        propostasChartInstance.update();
        return;
    }

    const data = {
        labels: ['Aguardando', 'Em Análise', 'Pendente', 'Retorno', 'Aprovadas', 'Canceladas'],
        datasets: [{
            label: 'Status das Propostas',
            data: chartValues,
            backgroundColor: ['rgb(108, 117, 125)', 'rgb(13, 110, 253)', 'rgb(255, 193, 7)', 'rgb(13, 202, 240)', 'rgb(25, 135, 84)', 'rgb(220, 53, 69)'],
            hoverOffset: 4,
            borderWidth: 0
        }]
    };

    propostasChartInstance = new Chart(ctx, {
        type: 'doughnut',
        data: data,
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { position: 'top' } }
        }
    });
}

// ===================================================================================
// TELA DE NOVA PROPOSTA / EDIÇÃO
// ===================================================================================

/**
 * Converte um objeto File para uma string Base64.
 * @param {File} file - O arquivo a ser convertido.
 * @returns {Promise<string>} Uma promise que resolve com a string Base64.
 */
function fileToBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = () => resolve(reader.result);
        reader.onerror = error => reject(error);
    });
}

/**
 * Adiciona arquivos selecionados ao array de documentos da nova proposta.
 * @param {Event} event - O evento do input de arquivo.
 */
async function adicionarAnexosNovaProposta(event) {
    const files = event.target.files;
    if (!files) return;
    
    event.target.disabled = true;
    for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const base64completo = await fileToBase64(file);
        documentosNovaProposta.push({ nome: file.name, conteudoBase64: base64completo.split(',')[1] });
    }
    event.target.value = '';
    event.target.disabled = false;
    renderAnexosNovaProposta();
}

/**
 * Remove um anexo da lista de documentos da nova proposta.
 * @param {number} index - O índice do documento a ser removido.
 */
function removerAnexoNovaProposta(index) {
    documentosNovaProposta.splice(index, 1);
    renderAnexosNovaProposta();
}

/**
 * Renderiza a lista de arquivos anexados na interface da nova proposta.
 */
function renderAnexosNovaProposta() {
    const lista = document.getElementById('lista-anexos-nova-proposta');
    if(!lista) return;
    lista.innerHTML = '';
    documentosNovaProposta.forEach((doc, index) => {
        lista.innerHTML += `
            <li class="list-group-item d-flex justify-content-between align-items-center py-1 bg-light">
                <span class="small text-truncate"><i class="bi bi-file-earmark-pdf text-danger me-2"></i>${doc.nome}</span>
                <button type="button" class="btn btn-sm text-danger p-0" onclick="removerAnexoNovaProposta(${index})" title="Remover"><i class="bi bi-trash"></i></button>
            </li>
        `;
    });
}

/**
 * Abre e reseta a tela de "Nova Proposta", voltando ao passo inicial de busca por CPF.
 * Limpa todos os campos e variáveis de estado relacionadas.
 */
function abrirNovaProposta() {
    modoEdicaoProposta = false;
    numeroPropostaEdicao = null;
    document.getElementById('titulo-nova-proposta').innerText = 'Incluir Nova Proposta';

    document.getElementById('step-cpf').classList.remove('d-none');
    document.getElementById('step-formulario').classList.add('d-none');
    document.getElementById('busca-cpf').value = '';
    
    const form = document.getElementById('form-nova-proposta');
    if(form) form.reset();
    
    documentosNovaProposta = [];
    renderAnexosNovaProposta();

    document.getElementById('foto-preview').src = 'https://via.placeholder.com/150?text=Foto';
    document.getElementById('foto-preview').classList.remove('d-none');
    document.getElementById('camera-video').classList.add('d-none');
    fecharCamera();
    
    showView('nova-proposta');
}

/**
 * Aplica uma máscara de CPF (000.000.000-00) a um campo de input.
 * @param {HTMLInputElement} campo - O elemento de input.
 */
function mascaraCPF(campo) {
    let cpf = campo.value.replace(/\D/g, ''); // Remove tudo o que não é número
    if (cpf.length > 11) cpf = cpf.substring(0, 11); // Limita a 11 números
    
    cpf = cpf.replace(/(\d{3})(\d)/, '$1.$2'); // Adiciona ponto após o 3º dígito
    cpf = cpf.replace(/(\d{3})(\d)/, '$1.$2'); // Adiciona ponto após o 6º dígito
    cpf = cpf.replace(/(\d{3})(\d{1,2})$/, '$1-$2'); // Adiciona traço após o 9º dígito
    
    campo.value = cpf;
}

/**
 * Aplica uma máscara de telefone/celular a um campo de input.
 * @param {HTMLInputElement} campo - O elemento de input.
 */
function mascaraTelefone(campo) {
    let tel = campo.value.replace(/\D/g, ''); // Remove tudo o que não é número
    if (tel.length > 11) tel = tel.substring(0, 11); // Limita a 11 números
    
    if (tel.length > 10) tel = tel.replace(/^(\d{2})(\d{5})(\d{4}).*/, '($1)$2-$3');
    else if (tel.length > 5) tel = tel.replace(/^(\d{2})(\d{4})(\d{0,4}).*/, '($1)$2-$3');
    else if (tel.length > 2) tel = tel.replace(/^(\d{2})(\d{0,5})/, '($1)$2');
    
    campo.value = tel;
}

/**
 * Valida um número de CPF usando o algoritmo de cálculo dos dígitos verificadores.
 * @param {string} cpf - O CPF a ser validado (pode conter máscara).
 * @returns {boolean} `true` se o CPF for válido, `false` caso contrário.
 */
function validarCPF(cpf) {
    cpf = cpf.replace(/[^\d]+/g, '');
    
    if (cpf === '' || cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;

    let soma = 0;
    let resto;

    for (let i = 1; i <= 9; i++) soma = soma + parseInt(cpf.substring(i - 1, i)) * (11 - i);
    resto = (soma * 10) % 11;
    if ((resto === 10) || (resto === 11)) resto = 0;
    if (resto !== parseInt(cpf.substring(9, 10))) return false;

    soma = 0;
    for (let i = 1; i <= 10; i++) soma = soma + parseInt(cpf.substring(i - 1, i)) * (12 - i);
    resto = (soma * 10) % 11;
    if ((resto === 10) || (resto === 11)) resto = 0;
    if (resto !== parseInt(cpf.substring(10, 11))) return false;

    return true;
}

/**
 * Prepara a tela de "Nova Proposta" para funcionar em modo de edição.
 * Preenche os dados da proposta que estava sendo visualizada.
 */
async function prepararEdicaoProposta() {
    if (!currentPropostaNumero) return;
    
    modoEdicaoProposta = true;
    numeroPropostaEdicao = currentPropostaNumero;
    document.getElementById('titulo-nova-proposta').innerText = `Editar Proposta #${numeroPropostaEdicao}`;
    
    const cpfOriginal = document.getElementById('detalhe-cpf').innerText;
    abrirNovaProposta(); // Reseta os campos e mostra a aba
    
    document.getElementById('busca-cpf').value = cpfOriginal;
    await verificarCPF();
    
    const valorFormatado = document.getElementById('detalhe-valor').innerText;
    document.getElementById('prop-valor').value = valorFormatado.replace('R$ ', '');
}

/**
 * Verifica o CPF digitado, valida-o e busca os dados do cliente na API.
 * Se o cliente for encontrado, preenche o formulário. Senão, permite o cadastro.
 */
async function verificarCPF() {
    const cpfInput = document.getElementById('busca-cpf').value.trim();
    const cpfLimpo = cpfInput.replace(/\D/g, ''); // Limpa pontuações para validar e buscar
    
    if (!validarCPF(cpfLimpo)) {
        alert('CPF inválido. Por favor, verifique o número digitado.');
        return;
    }

    const btn = document.querySelector('#step-cpf button');
    const originalText = btn.innerHTML;
    btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Buscando...';
    btn.disabled = true;
    
    try {
        const response = await fetch(`http://localhost:3000/api/associados/${cpfLimpo}`);
        const data = await response.json();

        document.getElementById('step-cpf').classList.add('d-none');
        document.getElementById('step-formulario').classList.remove('d-none');
        
        document.getElementById('prop-cliente-cpf').value = cpfInput;

        if (data.sucesso) {
            const cliente = data.dados;
            
            document.getElementById('prop-cliente-nome').value = cliente.Nome || '';
            document.getElementById('prop-email').value = cliente.email || '';
            document.getElementById('prop-celular').value = cliente.Tel_Whatsapp || cliente.Tel_Familiar || '';
            document.getElementById('prop-telefone').value = cliente.Tel_Trabalho || '';
            document.getElementById('prop-rg').value = cliente.Rg || '';
            document.getElementById('prop-cep').value = cliente.Cep || '';
            document.getElementById('prop-endereco').value = cliente.Endereco || '';
            document.getElementById('prop-numero').value = cliente.Numero || '';
            document.getElementById('prop-complemento').value = cliente.Complemento || '';
            document.getElementById('prop-bairro').value = cliente.Bairro || '';
            document.getElementById('prop-cidade').value = cliente.Cidade || '';
            document.getElementById('prop-estado').value = cliente.Estado || '';
            
            document.getElementById('prop-celular').value = cliente.Tel_Whatsapp || '';
            document.getElementById('prop-telefone').value = cliente.Tel_Familiar || '';
            mascaraTelefone(document.getElementById('prop-celular'));
            mascaraTelefone(document.getElementById('prop-telefone'));
            
            document.getElementById('prop-nome-mae').value = cliente.Filiacao_Mae || '';
            document.getElementById('prop-nome-pai').value = cliente.Filiacao_Pai || '';
            document.getElementById('prop-empresa').value = cliente.Emp_Trabalho || '';
            document.getElementById('prop-profissao').value = cliente.Car_Trabalho || '';
            
            document.getElementById('prop-banco').value = cliente.Banco || '';
            document.getElementById('prop-agencia').value = cliente.Agencia || '';
            document.getElementById('prop-digito-agencia').value = cliente.Dv_Agencia || '';
            document.getElementById('prop-conta').value = cliente.ContaCorrente || '';
            document.getElementById('prop-digito-conta').value = cliente.Dv_ContaCorrente || '';
            document.getElementById('prop-operacao').value = cliente.Codoperacao || '';
            
            if (cliente.DataNasc) {
                document.getElementById('prop-data-nascimento').value = cliente.DataNasc.split('T')[0];
            }
            
            if (cliente.FotoBase64) {
                document.getElementById('foto-preview').src = 'data:image/png;base64,' + cliente.FotoBase64;
                document.getElementById('foto-preview').classList.remove('d-none');
                document.getElementById('camera-video').classList.add('d-none');
            } else {
                document.getElementById('foto-preview').src = 'https://via.placeholder.com/150?text=Foto';
            }

            alert(`Cliente ${cliente.Nome} localizado! Os dados foram preenchidos automaticamente.`);
        } else {
            alert('Cliente não encontrado em nossa base. Por favor, realize o cadastro completo.');
        }
    } catch (error) {
        console.error('Erro de conexão:', error);
        alert('Erro ao se conectar com o banco de dados.');
    } finally {
        btn.innerHTML = originalText;
        btn.disabled = false;
    }
}

/**
 * Busca um endereço a partir de um CEP usando a API pública ViaCEP.
 */
function buscarCEP() {
    let cep = document.getElementById('prop-cep').value.replace(/\D/g, '');
    
    if (cep.length !== 8) return; // Só busca se tiver 8 dígitos

    fetch(`https://viacep.com.br/ws/${cep}/json/`)
        .then(response => response.json())
        .then(data => {
            if (!data.erro) {
                document.getElementById('prop-endereco').value = data.logradouro || '';
                document.getElementById('prop-bairro').value = data.bairro || '';
                document.getElementById('prop-cidade').value = data.localidade || '';
                document.getElementById('prop-estado').value = data.uf || '';
                document.getElementById('prop-numero').focus();
            } else {
                alert('CEP não encontrado.');
            }
        })
        .catch(error => console.error('Erro ao buscar o CEP:', error));
}

/**
 * Coleta todos os dados do formulário, monta o payload e envia para a API
 * para criar ou atualizar uma proposta.
 */
async function enviarProposta(event) {
    event.preventDefault(); // Impede o recarregamento da página
    
    const btnSubmit = document.querySelector('#form-nova-proposta button[type="submit"]');
    const origTxt = btnSubmit.innerHTML;
    btnSubmit.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Processando...';
    btnSubmit.disabled = true;

    try {
        const currentUser = JSON.parse(localStorage.getItem(CURRENT_USER_KEY));
        
        let valorStr = document.getElementById('prop-valor').value;
        valorStr = valorStr.replace(/[^\d,]/g, '').replace(',', '.');
        const valorFloat = parseFloat(valorStr) || 0;
        
        let fotoBase64 = null;
        const fotoSrc = document.getElementById('foto-preview').src;
        if (fotoSrc && fotoSrc.startsWith('data:image')) {
            fotoBase64 = fotoSrc.split(',')[1];
        }

        const payload = {
            cliente: {
                cpf: document.getElementById('prop-cliente-cpf').value.replace(/\D/g, ''),
                nome: document.getElementById('prop-cliente-nome').value,
                dataNascimento: document.getElementById('prop-data-nascimento').value,
                estadoCivil: document.getElementById('prop-estado-civil').value,
                email: document.getElementById('prop-email').value,
                rg: document.getElementById('prop-rg').value,
                cep: document.getElementById('prop-cep').value,
                endereco: document.getElementById('prop-endereco').value,
                numero: document.getElementById('prop-numero').value,
                complemento: document.getElementById('prop-complemento').value,
                bairro: document.getElementById('prop-bairro').value,
                cidade: document.getElementById('prop-cidade').value,
                estado: document.getElementById('prop-estado').value,
                celular: document.getElementById('prop-celular').value,
                telefone: document.getElementById('prop-telefone').value,
                nomeMae: document.getElementById('prop-nome-mae').value,
                nomePai: document.getElementById('prop-nome-pai').value,
                empresaTrabalho: document.getElementById('prop-empresa').value,
                cargoTrabalho: document.getElementById('prop-profissao').value,
                banco: document.getElementById('prop-banco').value,
                agencia: document.getElementById('prop-agencia').value,
                digitoAgencia: document.getElementById('prop-digito-agencia').value,
                conta: document.getElementById('prop-conta').value,
                digitoConta: document.getElementById('prop-digito-conta').value,
                operacao: document.getElementById('prop-operacao').value,
                foto: fotoBase64
            },
            proposta: {
                valor: valorFloat,
                codCorretor: currentUser.id,
                nomCorretor: currentUser.name
            },
            documentos: documentosNovaProposta
        };

        const url = modoEdicaoProposta ? `http://localhost:3000/api/propostas/${numeroPropostaEdicao}` : 'http://localhost:3000/api/propostas';
        const method = modoEdicaoProposta ? 'PUT' : 'POST';

        const res = await fetch(url, {
            method: method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)
        });
        const data = await res.json();
        
        if (data.sucesso) {
            alert(data.mensagem);
            abrirNovaProposta(); // Reseta o form para limpar a tela
            showView('dashboard'); // Volta pro início
            carregarDashboard(currentUser.id); // Atualiza os números no topo da tela!
        } else { alert('Erro: ' + data.erro); }
    } catch(e) { console.error(e); alert('Falha ao conectar com o banco de dados.'); }
    finally { btnSubmit.innerHTML = origTxt; btnSubmit.disabled = false; }
}

// ========================================================
// CÂMERA E FOTO DO CLIENTE
// ========================================================

/**
 * Exibe um preview da imagem de um arquivo selecionado pelo usuário.
 * @param {Event} event - O evento do input de arquivo.
 */
function previewFotoUpload(event) {
    const file = event.target.files[0];
    if (file) {
        const reader = new FileReader();
        reader.onload = function(e) {
            document.getElementById('foto-preview').src = e.target.result;
            document.getElementById('foto-preview').classList.remove('d-none');
            document.getElementById('camera-video').classList.add('d-none');
            fecharCamera();
        };
        reader.readAsDataURL(file);
    }
}

/**
 * Solicita permissão e abre a webcam do usuário, exibindo o vídeo na tela.
 */
async function abrirCamera() {
    try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        streamCamera = stream;
        const video = document.getElementById('camera-video');
        video.srcObject = stream;
        
        document.getElementById('foto-preview').classList.add('d-none');
        video.classList.remove('d-none');
        document.getElementById('btn-abrir-camera').classList.add('d-none');
        document.getElementById('btn-capturar-foto').classList.remove('d-none');
    } catch (err) {
        console.error("Erro ao acessar a câmera: ", err);
        alert("Não foi possível acessar a câmera. Verifique se você concedeu as permissões necessárias.");
    }
}

/**
 * Captura o frame atual do vídeo da câmera e o define como a foto de preview.
 */
function capturarFoto() {
    const video = document.getElementById('camera-video');
    const canvas = document.getElementById('camera-canvas');
    const preview = document.getElementById('foto-preview');
    
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    
    preview.src = canvas.toDataURL('image/png');
    
    fecharCamera();
    video.classList.add('d-none');
    preview.classList.remove('d-none');
    document.getElementById('btn-capturar-foto').classList.add('d-none');
    document.getElementById('btn-abrir-camera').classList.remove('d-none');
}

/**
 * Para todas as trilhas de mídia do stream da câmera, efetivamente desligando-a.
 */
function fecharCamera() {
    if (streamCamera) {
        streamCamera.getTracks().forEach(track => track.stop());
        streamCamera = null;
    }
}

// ===================================================================================
// TELA "MINHAS PROPOSTAS" (LISTAGEM)
// ===================================================================================

/**
 * Atalho para visualizar a tela "Minhas Propostas" com o filtro de pendências já aplicado.
 */
function verPendencias() {
    document.getElementById('filtro-status-propostas').value = 'pendencias';
    document.getElementById('busca-propostas').value = '';
    renderTabelaPropostas();
    showView('propostas');
}

/**
 * Renderiza a tabela de propostas na tela "Minhas Propostas",
 * aplicando os filtros de texto e status selecionados.
 */
function renderTabelaPropostas() {
    const tbody = document.getElementById('tbody-propostas');
    if (!tbody) return;
    tbody.innerHTML = '';
    
    const termoBusca = document.getElementById('busca-propostas').value.toLowerCase();
    const statusFiltro = document.getElementById('filtro-status-propostas').value;
    
    const propostasOrdenadas = [...todasPropostas].sort((a, b) => (parseInt(b.Numero) || 0) - (parseInt(a.Numero) || 0));
    
    let exibidos = 0;

    propostasOrdenadas.forEach(p => {
        const nome = p.NomAssociado ? p.NomAssociado.toLowerCase() : '';
        const cpf = p.CpfAssociado ? p.CpfAssociado.replace(/\D/g, '') : '';
        const dataFormatada = p.DtProposta ? new Date(p.DtProposta).toLocaleDateString('pt-BR', {timeZone: 'UTC'}) : '';
        const valorFmt = `R$ ${parseFloat(p.ValorProposta || 0).toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
        const badgeClasses = getBadgeClasses(p.NomStatus).join(' ');
        const statusUpper = p.NomStatus ? p.NomStatus.toUpperCase() : '';
        const nomeSafe = p.NomAssociado ? p.NomAssociado.replace(/'/g, "\\'") : '';
        const iconeNaoLida = p.MsgNaoLidas > 0 ? `<span class="badge bg-danger rounded-pill pulse-anim mb-1"><i class="bi bi-envelope-fill"></i> Nova Mensagem</span><br>` : '';
        
        let cpfFormatado = p.CpfAssociado || '';
        if(cpfFormatado.length === 11) cpfFormatado = cpfFormatado.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
        
        const termoBuscaNumeros = termoBusca.replace(/\D/g, '');
        const matchTexto = termoBusca === '' || nome.includes(termoBusca) || (termoBuscaNumeros !== '' && cpf.includes(termoBuscaNumeros));
        
        let matchStatus = true;
        if (statusFiltro === '1') matchStatus = statusUpper.includes('AGUARDANDO');
        else if (statusFiltro === '2') matchStatus = statusUpper.includes('ANALISE') || statusUpper.includes('ANÁLISE');
        else if (statusFiltro === '3') matchStatus = statusUpper.includes('PENDENTE');
        else if (statusFiltro === '5') matchStatus = statusUpper.includes('RETORNO');
        else if (statusFiltro === '4') matchStatus = statusUpper.includes('APROVADA') || statusUpper.includes('DEFERIDA');
        else if (statusFiltro === '6') matchStatus = statusUpper.includes('CANCELADA');
        else if (statusFiltro === 'pendencias') matchStatus = statusUpper.includes('PENDENTE') || statusUpper.includes('RETORNO');
        
        if (matchTexto && matchStatus) {
            tbody.innerHTML += `
                <tr onclick="showDetail('${p.Numero || ''}', '${nomeSafe}', '${cpfFormatado}', '${valorFmt}', '${p.NomStatus}', '${dataFormatada}')" style="cursor: pointer;">
                    <td><strong>${iconeNaoLida}${p.Numero || ''}</strong></td>
                    <td>${p.NomAssociado}</td>
                    <td>${cpfFormatado}</td>
                    <td>${dataFormatada}</td>
                    <td>${valorFmt}</td>
                    <td><span class="badge ${badgeClasses}">${p.NomStatus}</span></td>
                    <td><i class="bi bi-chevron-right"></i></td>
                </tr>
            `;
            exibidos++;
        }
    });
    
    if (exibidos === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">Nenhuma proposta encontrada.</td></tr>';
    }
}

/**
 * Função de gatilho para os filtros da tela "Minhas Propostas".
 */
function filtrarPropostas() {
    renderTabelaPropostas();
}

/**
 * Envia uma requisição para a API para cancelar (desistir) da proposta atual.
 * Atualiza a UI em caso de sucesso.
 */
async function desistirProposta() {
    if (!currentPropostaNumero) return;
    
    const confirmacao = confirm('Tem certeza que deseja desistir desta proposta? O cliente perderá a oferta e a ação não poderá ser desfeita.');
    
    if (confirmacao) {
        const btn = document.getElementById('btn-desistir-proposta');
        const origText = btn.innerHTML;
        btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Cancelando...';
        btn.disabled = true;
        
        try {
            const currentUser = JSON.parse(localStorage.getItem(CURRENT_USER_KEY));
            const res = await fetch(`http://localhost:3000/api/propostas/${currentPropostaNumero}/cancelar`, {
                method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ usuario: currentUser.name })
            });
            const data = await res.json();
            
            if (data.sucesso) {
                const statusBadge = document.getElementById('detalhe-status');
                statusBadge.className = 'badge bg-danger';
                statusBadge.innerText = 'CANCELADA';
                currentPropostaStatus = 'CANCELADA';
                btn.classList.add('d-none');
                alert('A proposta foi cancelada com sucesso.');
                
                carregarHistorico(currentPropostaNumero);
                carregarDashboard(currentUser.id); // Puxa as propostas atualizadas por baixo dos panos
            } else { alert('Erro ao cancelar: ' + (data.erro || 'Falha desconhecida.')); }
        } catch(e) { alert('Erro de comunicação com o servidor.'); }
        finally { btn.innerHTML = origText; btn.disabled = false; }
    }
}

/**
 * Gera e faz o download de um comprovante em PDF para a proposta atual.
 * Utiliza a biblioteca jsPDF.
 */
async function imprimirComprovante() {
    const btn = document.getElementById('btn-imprimir-comprovante');
    const origTxt = btn.innerHTML;
    btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Gerando...';
    btn.disabled = true;
    
    try {
        const resEmpresa = await fetch('http://localhost:3000/api/empresa');
        const empresa = await resEmpresa.json();

        const { jsPDF } = window.jspdf;
        const doc = new jsPDF();
        
        const dataEmissao = new Date().toLocaleString('pt-BR');
        
        doc.setFont("helvetica", "bold");
        doc.setFontSize(24);
        doc.setTextColor(33, 37, 41);
        doc.text(empresa.NOME || "EMPRESA", 20, 20);
        
        doc.setFontSize(10);
        doc.text(`${empresa.RAZAOSOCIAL || "EMPRESA"} - ${empresa.CIDADE || "CIDADE"} / ${empresa.ESTADO || "UF"}`, 20, 28);
        doc.setFont("helvetica", "normal");
        doc.text(`CNPJ: ${empresa.CNPJ || "00.000.000/0000-00"}`, 20, 33);
        doc.text(`Emitido em: ${dataEmissao}`, 190, 33, { align: "right" });
        
        doc.setLineWidth(0.5);
        doc.line(20, 38, 190, 38);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.text("COMPROVANTE DE SOLICITAÇÃO DE CRÉDITO", 105, 52, { align: "center" });
    
    const dadosProposta = [
        ["Número da Proposta:", currentPropostaNumero],
        ["Nome do Cliente:", document.getElementById('detalhe-cliente').innerText],
        ["CPF do Cliente:", document.getElementById('detalhe-cpf').innerText],
        ["Data da Solicitação:", document.getElementById('detalhe-data').innerText],
        ["Valor Pretendido:", document.getElementById('detalhe-valor').innerText],
        ["Status Atual:", document.getElementById('detalhe-status').innerText]
    ];

    doc.autoTable({
        startY: 62,
        body: dadosProposta,
        theme: 'grid',
        styles: { fontSize: 11, cellPadding: 6, textColor: [33, 37, 41], lineColor: [200, 200, 200] },
        columnStyles: {
            0: { fontStyle: 'bold', fillColor: [248, 249, 250], width: 60 },
            1: { width: 90 }
        },
        margin: { left: 30 }
    });
    
    const finalY = doc.lastAutoTable.finalY + 20;
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    const termoTexto = "Este documento serve apenas como comprovante de registro de uma solicitação de proposta " +
                       "de crédito no sistema SCPWEB. A aprovação e liberação dos valores solicitados estão sujeitas " +
                       "exclusivamente à análise cadastral e à política de crédito da instituição financeira.";
    doc.text(termoTexto, 20, finalY, { maxWidth: 170, align: "justify" });
    
    doc.line(65, finalY + 45, 145, finalY + 45);
    doc.setFont("helvetica", "bold");
    doc.text("Assinatura do Consultor Responsável", 105, finalY + 50, { align: "center" });
    
    doc.setFontSize(8);
    doc.setFont("helvetica", "italic");
    doc.setTextColor(150, 150, 150);
    doc.text("Documento gerado eletronicamente pelo sistema SCPWEB", 105, 280, { align: "center" });
    
    doc.save(`Comprovante_Proposta_${currentPropostaNumero}.pdf`);
    } catch (error) {
        console.error('Erro ao gerar PDF:', error);
        alert('Erro ao buscar dados da empresa para gerar o PDF.');
    } finally {
        btn.innerHTML = origTxt;
        btn.disabled = false;
    }
}

/**
 * Gera e faz o download de um dossiê/ficha cadastral completo do cliente e da proposta.
 * Utiliza a biblioteca jsPDF com o plugin autoTable.
 */
async function imprimirDossie() {
    const btn = document.getElementById('btn-imprimir-dossie');
    const origTxt = btn.innerHTML;
    btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Gerando...';
    btn.disabled = true;
    
    try {
        const resEmpresa = await fetch('http://localhost:3000/api/empresa');
        const empresa = await resEmpresa.json();
        
        const cpfLimpo = document.getElementById('detalhe-cpf').innerText.replace(/\D/g, '');
        const resCliente = await fetch(`http://localhost:3000/api/associados/${cpfLimpo}`);
        const dataCliente = await resCliente.json();
        const c = dataCliente.sucesso ? dataCliente.dados : {};

        const { jsPDF } = window.jspdf;
        const doc = new jsPDF();
        
        doc.setFont("helvetica", "bold");
        doc.setFontSize(20);
        doc.setTextColor(33, 37, 41);
        doc.text(empresa.NOME || "EMPRESA", 105, 20, { align: "center" });
        doc.setFontSize(10);
        doc.setFont("helvetica", "normal");
        doc.text(`${empresa.RAZAOSOCIAL || "EMPRESA"} - CNPJ: ${empresa.CNPJ || ""}`, 105, 26, { align: "center" });
        
        doc.setLineWidth(0.5);
        doc.line(20, 30, 190, 30);

        doc.setFont("helvetica", "bold");
        doc.setFontSize(14);
        doc.text("FICHA CADASTRAL / DOSSIÊ DA PROPOSTA", 105, 40, { align: "center" });
        
        doc.setFontSize(10);
        doc.text(`Proposta Nº: ${currentPropostaNumero}`, 20, 50);
        doc.text(`Status Atual: ${document.getElementById('detalhe-status').innerText}`, 120, 50);
        doc.text(`Valor Pretendido: ${document.getElementById('detalhe-valor').innerText}`, 20, 56);
        doc.text(`Data de Solicitação: ${document.getElementById('detalhe-data').innerText}`, 120, 56);
        
        doc.autoTable({
            startY: 62,
            head: [['Dados Pessoais', '']],
            body: [
                ['Nome Completo:', c.Nome || ''],
                ['CPF:', c.Cpf ? c.Cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : ''],
                ['RG:', c.Rg || ''],
                ['Data de Nascimento:', c.DataNasc ? new Date(c.DataNasc).toLocaleDateString('pt-BR', {timeZone: 'UTC'}) : ''],
                ['Estado Civil:', c.EstadoCivil || ''],
                ['Nome da Mãe:', c.Filiacao_Mae || ''],
                ['Nome do Pai:', c.Filiacao_Pai || '']
            ],
            theme: 'grid',
            headStyles: { fillColor: [230, 230, 230], textColor: [0, 0, 0] },
            columnStyles: { 0: { fontStyle: 'bold', width: 50 } }
        });

        doc.autoTable({
            startY: doc.lastAutoTable.finalY + 5,
            head: [['Contato e Endereço', '']],
            body: [
                ['Celular (WhatsApp):', c.Tel_Whatsapp || ''],
                ['Telefone Fixo:', c.Tel_Familiar || ''],
                ['E-mail:', c.email || ''],
                ['Endereço:', `${c.Endereco || ''}, ${c.Numero || ''} ${c.Complemento ? '- ' + c.Complemento : ''}`],
                ['Bairro / CEP:', `${c.Bairro || ''} / ${c.Cep || ''}`],
                ['Cidade / Estado:', `${c.Cidade || ''} / ${c.Estado || ''}`]
            ],
            theme: 'grid',
            headStyles: { fillColor: [230, 230, 230], textColor: [0, 0, 0] },
            columnStyles: { 0: { fontStyle: 'bold', width: 50 } }
        });

        doc.autoTable({
            startY: doc.lastAutoTable.finalY + 5,
            head: [['Dados Profissionais', '']],
            body: [
                ['Empresa:', c.Emp_Trabalho || ''],
                ['Cargo/Profissão:', c.Car_Trabalho || '']
            ],
            theme: 'grid',
            headStyles: { fillColor: [230, 230, 230], textColor: [0, 0, 0] },
            columnStyles: { 0: { fontStyle: 'bold', width: 50 } }
        });

        doc.autoTable({
            startY: doc.lastAutoTable.finalY + 5,
            head: [['Dados Bancários', '']],
            body: [
                ['Banco:', c.Banco || ''],
                ['Agência:', `${c.Agencia || ''}-${c.Dv_Agencia || ''}`],
                ['Conta Corrente:', `${c.ContaCorrente || ''}-${c.Dv_ContaCorrente || ''}`],
                ['Operação:', c.Codoperacao || '']
            ],
            theme: 'grid',
            headStyles: { fillColor: [230, 230, 230], textColor: [0, 0, 0] },
            columnStyles: { 0: { fontStyle: 'bold', width: 50 } }
        });

        const finalY = doc.lastAutoTable.finalY + 30;
        
        doc.line(20, finalY, 90, finalY);
        doc.setFont("helvetica", "bold");
        doc.text("Assinatura do Cliente", 55, finalY + 5, { align: "center" });

        doc.line(120, finalY, 190, finalY);
        doc.text("Assinatura do Consultor", 155, finalY + 5, { align: "center" });

        doc.save(`Dossie_Proposta_${currentPropostaNumero}.pdf`);
    } catch (error) {
        console.error('Erro ao gerar Dossiê:', error);
        alert('Erro ao buscar dados completos do cliente para gerar o Dossiê.');
    } finally {
        btn.innerHTML = origTxt;
        btn.disabled = false;
    }
}

/**
 * Envia uma nova mensagem para o chat da proposta atual.
 */
async function enviarMensagemChat() {
    const input = document.getElementById('chat-nova-mensagem');
    const texto = input.value.trim();
    if (!texto || !currentPropostaNumero) return;
    
    input.disabled = true;
    
    try {
        const currentUser = JSON.parse(localStorage.getItem(CURRENT_USER_KEY));
        const payload = {
            codOrigem: currentUser.id,
            nomOrigem: currentUser.name,
            codDestino: 0, // Central ADM (Fixo para este exemplo)
            nomDestino: 'CENTRAL',
            mensagem: texto
        };
        
        await fetch(`http://localhost:3000/api/propostas/${currentPropostaNumero}/chat`, {
            method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)
        });
        
        input.value = '';
        carregarChat(currentPropostaNumero);
    } catch(e) { alert('Erro ao enviar mensagem.'); }
    finally { input.disabled = false; input.focus(); }
}

// ===================================================================================
// TELA "CONSULTAR CONTRATOS"
// ===================================================================================

/**
 * Abre e reseta a tela de "Consultar Contratos", voltando ao passo de busca por CPF.
 */
function abrirConsultaSaldo() {
    document.getElementById('step-busca-saldo').classList.remove('d-none');
    document.getElementById('step-dados-saldo').classList.add('d-none');
    document.getElementById('busca-cpf-saldo').value = '';
    
    showView('consulta-saldo');
    
    document.querySelectorAll('.nav-link').forEach(link => link.classList.remove('active'));
    const navLink = document.querySelector('a[onclick="abrirConsultaSaldo()"]');
    if (navLink) navLink.classList.add('active');
    
    document.getElementById('saldo-ano-base').value = new Date().getFullYear();
}

/**
 * Busca os contratos de um cliente por CPF e renderiza os resultados na tela.
 */
async function consultarSaldoCPF() {
    const cpfInput = document.getElementById('busca-cpf-saldo').value.trim();
    const cpfLimpo = cpfInput.replace(/\D/g, '');
    const anoBase = document.getElementById('saldo-ano-base').value;
    
    if (cpfLimpo.length !== 11) {
        alert('Por favor, informe um CPF completo e válido.');
        return;
    }

    const btn = document.querySelector('#step-busca-saldo button');
    const originalText = btn.innerHTML;
    btn.innerHTML = '<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Consultando...';
    btn.disabled = true;

    try {
        const currentUser = JSON.parse(localStorage.getItem(CURRENT_USER_KEY));
        const queryParams = new URLSearchParams({
            role: currentUser.role,
            id: currentUser.id,
            codGrupo: currentUser.codGrupo || '',
            ano: anoBase || ''
        });

        const response = await fetch(`http://localhost:3000/api/contratos/${cpfLimpo}?${queryParams}`);
        const data = await response.json();

        if (!data.sucesso) {
            alert(data.mensagem || 'Erro ao buscar contratos.');
            return;
        }
        
        dadosContratosGlobais = data;

        document.getElementById('step-busca-saldo').classList.add('d-none');
        document.getElementById('step-dados-saldo').classList.remove('d-none');
        
        document.getElementById('saldo-cpf').innerText = data.cliente.cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
        document.getElementById('saldo-nome').innerText = data.cliente.nome;
        
        document.getElementById('saldo-observacoes').innerText = data.cliente.obs || 'Nenhuma observação registrada para este cliente.';
        
        const tbody = document.getElementById('tbody-contratos');
        tbody.innerHTML = '';
        
        let totalFinanciadoGeral = 0, totalContratoGeral = 0, totalPagoGeral = 0, totalAbertoGeral = 0;
        const hoje = new Date();
        hoje.setHours(0,0,0,0);

        data.contratos.forEach(c => {
            const dataCredito = c.Data ? new Date(c.Data).toLocaleDateString('pt-BR', {timeZone: 'UTC'}) : '-';
            
            let dataTermino = '-';
            if (c.parcelas && c.parcelas.length > 0) {
                const ultParc = c.parcelas[c.parcelas.length - 1];
                dataTermino = ultParc.DtVencimento ? new Date(ultParc.DtVencimento).toLocaleDateString('pt-BR', {timeZone: 'UTC'}) : '-';
            }

            const valorFinanciado = parseFloat(c.Valor || 0);
            totalFinanciadoGeral += valorFinanciado;
            const valorFinanciadoFmt = valorFinanciado.toLocaleString('pt-BR', {minimumFractionDigits: 2});

            let htmlParcelas = '';
            let somaParcelasContrato = 0;
            if(c.parcelas) {
                c.parcelas.forEach(p => {
                    let statusBadge = '';
                    let dtPag = p.DtPagamento ? new Date(p.DtPagamento) : null;
                    let dtVenc = p.DtVencimento ? new Date(p.DtVencimento) : null;
                    const valorParc = parseFloat(p.Valor || 0);
                    
                    somaParcelasContrato += valorParc;
                    
                    if (dtPag) {
                        statusBadge = '<span class="badge bg-success">PAGO</span>';
                        totalPagoGeral += parseFloat(p.ValorPago || valorParc);
                    } else if (dtVenc && dtVenc < hoje) {
                        statusBadge = '<span class="badge bg-danger">ATRASADA</span>';
                        totalAbertoGeral += valorParc;
                    } else {
                        statusBadge = '<span class="badge bg-warning text-dark">A VENCER</span>';
                        totalAbertoGeral += valorParc;
                    }
                    
                    const dtVencFmt = dtVenc ? dtVenc.toLocaleDateString('pt-BR', {timeZone: 'UTC'}) : '-';
                    const valorParcFmt = valorParc.toLocaleString('pt-BR', {minimumFractionDigits: 2});

                    htmlParcelas += `<tr><td>${p.Parcela}/${p.Totparcela || c.QParcela}</td><td>${dtVencFmt}</td><td>${valorParcFmt}</td><td>${statusBadge}</td></tr>`;
                });
            }

            totalContratoGeral += somaParcelasContrato;
            const valorTotalFmt = somaParcelasContrato.toLocaleString('pt-BR', {minimumFractionDigits: 2});

            tbody.innerHTML += `
                <tr>
                    <td class="text-nowrap"><button class="btn btn-sm btn-link text-decoration-none p-0 me-1" data-bs-toggle="collapse" data-bs-target="#parcelas-${c.Numero}" onclick="toggleExpandIcon(this)"><i class="bi bi-plus-square"></i></button> ${c.Numero.toString().padStart(8, '0')}</td>
                    <td>${dataCredito}</td>
                    <td>${dataTermino}</td>
                    <td>${valorFinanciadoFmt}</td>
                    <td><span class="text-primary fw-bold">${valorTotalFmt}</span></td>
                    <td>${c.QParcela || (c.parcelas ? c.parcelas.length : 0)}</td>
                    <td><span class="badge bg-secondary">${c.NomSituacao || '-'}</span></td>
                    <td>${c.NomGrupo || c.NomOrgao || '-'}</td>
                    <td>${c.NomCorretor || '-'}</td>
                </tr>
                <tr id="parcelas-${c.Numero}" class="collapse" style="background-color: #f8f9fa;">
                    <td colspan="9" class="p-0 border-0">
                        <div class="p-3 m-2 border rounded bg-white shadow-sm">
                            <h6 class="mb-3 text-primary"><i class="bi bi-list-check me-2"></i>Detalhamento de Parcelas - Contrato ${c.Numero}</h6>
                            <table class="table table-sm table-bordered mb-0">
                                <thead class="table-light">
                                    <tr>
                                        <th>Nº Parcela</th>
                                        <th>Vencimento</th>
                                        <th>Valor (R$)</th>
                                        <th>Status</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    ${htmlParcelas || '<tr><td colspan="4" class="text-center text-muted">Nenhuma parcela encontrada.</td></tr>'}
                                </tbody>
                            </table>
                        </div>
                    </td>
                </tr>
            `;
        });
        
        document.getElementById('saldo-valor-financiado').innerText = totalFinanciadoGeral.toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits:2});
        document.getElementById('saldo-valor-contrato').innerText = totalContratoGeral.toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits:2});
        document.getElementById('saldo-total-pago').innerText = totalPagoGeral.toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits:2});
        document.getElementById('saldo-total-aberto').innerText = totalAbertoGeral.toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits:2});
        
    } catch (error) {
        console.error("Erro na requisição:", error);
        alert('Falha na comunicação com o servidor de banco de dados.');
    } finally {
        btn.innerHTML = originalText;
        btn.disabled = false;
    }
}

/**
 * Alterna o ícone de um botão de expandir/recolher entre "+" e "-".
 * @param {HTMLButtonElement} btn - O botão que foi clicado.
 */
function toggleExpandIcon(btn) {
    const icon = btn.querySelector('i');
    if (icon.classList.contains('bi-plus-square')) {
        icon.classList.remove('bi-plus-square');
        icon.classList.add('bi-dash-square', 'text-danger');
    } else {
        icon.classList.remove('bi-dash-square', 'text-danger');
        icon.classList.add('bi-plus-square');
    }
}

/**
 * Gera um relatório em PDF (sintético ou analítico) dos contratos do cliente consultado.
 * @param {('sintetico'|'analitico')} tipo - O tipo de relatório a ser gerado.
 */
async function gerarRelatorioContratos(tipo) {
    if (!dadosContratosGlobais) {
        alert('Nenhum dado para exportar. Faça uma consulta primeiro.');
        return;
    }

    try {
        const resEmpresa = await fetch('http://localhost:3000/api/empresa');
        const empresa = await resEmpresa.json();

        const { jsPDF } = window.jspdf;
        const doc = new jsPDF(tipo === 'analitico' ? 'portrait' : 'landscape');
        
        const dataEmissao = new Date().toLocaleString('pt-BR');
        const nomeCliente = dadosContratosGlobais.cliente.nome;
        const cpfCliente = dadosContratosGlobais.cliente.cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");

        doc.setFontSize(14);
        doc.setFont("helvetica", "bold");
        doc.text(`${empresa.NOME || "EMPRESA"} - SCPWEB`, doc.internal.pageSize.width / 2, 15, { align: "center" });
        doc.setFontSize(10);
        doc.text(`Relatório ${tipo === 'sintetico' ? 'Sintético (Resumo)' : 'Analítico (Detalhado)'} de Contratos`, doc.internal.pageSize.width / 2, 22, { align: "center" });
        doc.text(`Cliente: ${nomeCliente} - CPF: ${cpfCliente}`, doc.internal.pageSize.width / 2, 28, { align: "center" });
        
        doc.setFontSize(8);
        doc.setFont("helvetica", "normal");
        doc.text(`Emissão: ${dataEmissao}`, doc.internal.pageSize.width - 15, 15, { align: "right" });
        
        doc.setLineWidth(0.5);
        doc.line(14, 32, doc.internal.pageSize.width - 14, 32);

        let startY = 40;

        if (tipo === 'sintetico') {
            const bodySintetico = dadosContratosGlobais.contratos.map(c => {
                let somaParc = 0;
                if(c.parcelas) c.parcelas.forEach(p => somaParc += parseFloat(p.Valor || 0));
                return [
                    c.Numero,
                    c.Data ? new Date(c.Data).toLocaleDateString('pt-BR', {timeZone: 'UTC'}) : '-',
                    `R$ ${parseFloat(c.Valor || 0).toLocaleString('pt-BR', {minimumFractionDigits: 2})}`,
                    `R$ ${somaParc.toLocaleString('pt-BR', {minimumFractionDigits: 2})}`,
                    c.QParcela || (c.parcelas ? c.parcelas.length : 0),
                    c.NomSituacao || '-',
                    c.NomGrupo || c.NomOrgao || '-',
                ];
            });

            doc.autoTable({
                startY: startY,
                head: [['Contrato', 'Data Crédito', 'Vl. Financiado', 'Vl. Total', 'Parcelas', 'Status', 'Convênio']],
                body: bodySintetico,
                theme: 'striped',
                headStyles: { fillColor: [41, 128, 185], textColor: 255, halign: 'center' },
                styles: { fontSize: 8, cellPadding: 3 },
                columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right', fontStyle: 'bold' }, 4: { halign: 'center' } }
            });
        } else {
            dadosContratosGlobais.contratos.forEach((c, index) => {
                if (startY > doc.internal.pageSize.height - 30) {
                    doc.addPage();
                    startY = 20;
                }

                let c_vrTotalRecebido = 0, c_vrPendente = 0, c_somaParc = 0;
                let c_qtdPagas = 0, c_qtdAbertas = 0;

                if (c.parcelas) {
                    c.parcelas.forEach(p => c_somaParc += parseFloat(p.Valor || 0));
                }

                doc.setFontSize(10);
                doc.setFont("helvetica", "bold");
                doc.setTextColor(41, 128, 185);
                doc.text(`Contrato: ${c.Numero} | Vl. Financiado: R$ ${parseFloat(c.Valor || 0).toLocaleString('pt-BR', {minimumFractionDigits: 2})} | Vl. Total: R$ ${c_somaParc.toLocaleString('pt-BR', {minimumFractionDigits: 2})} | Convênio: ${c.NomGrupo || c.NomOrgao || '-'}`, 14, startY);
                
                const bodyParcelas = (c.parcelas || []).map(p => {
                    const valorParc = parseFloat(p.Valor || 0);
                    if (p.DtPagamento) {
                        c_vrTotalRecebido += parseFloat(p.ValorPago || valorParc);
                        c_qtdPagas++;
                    } else {
                        c_vrPendente += valorParc;
                        c_qtdAbertas++;
                    }
                    return [
                        `${p.Parcela} / ${p.Totparcela || c.QParcela}`,
                        p.DtVencimento ? new Date(p.DtVencimento).toLocaleDateString('pt-BR', {timeZone: 'UTC'}) : '-',
                        `R$ ${valorParc.toLocaleString('pt-BR', {minimumFractionDigits: 2})}`,
                        p.DtPagamento ? `R$ ${parseFloat(p.ValorPago || valorParc).toLocaleString('pt-BR', {minimumFractionDigits: 2})}` : '-',
                        p.DtPagamento ? 'PAGO' : (new Date(p.DtVencimento) < new Date() ? 'ATRASADA' : 'A VENCER')
                    ];
                });

                doc.autoTable({
                    startY: startY + 4,
                    head: [['Nº Parcela', 'Vencimento', 'Valor Parcela', 'Valor Pago', 'Status']],
                    body: bodyParcelas.length > 0 ? bodyParcelas : [['-', '-', '-', 'Nenhuma parcela encontrada']],
                    theme: 'striped',
                    headStyles: { fillColor: [236, 240, 241], textColor: [44, 62, 80], halign: 'center' },
                    styles: { fontSize: 8, cellPadding: 2, halign: 'center' },
                    columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' } }
                });
                
                doc.autoTable({
                    startY: doc.lastAutoTable.finalY + 3,
                    head: [['VR FINANCIADO', 'VR TOTAL', 'VR RECEBIDO', 'VR PENDENTE', 'QTD PAGAS', 'QTD ABERTAS']],
                    body: [[
                        `R$ ${parseFloat(c.Valor || 0).toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`,
                        `R$ ${c_somaParc.toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`,
                        `R$ ${c_vrTotalRecebido.toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`,
                        `R$ ${c_vrPendente.toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`,
                        c_qtdPagas.toString(),
                        c_qtdAbertas.toString()
                    ]],
                    theme: 'grid',
                    headStyles: { fillColor: [189, 195, 199], textColor: [44, 62, 80], halign: 'center' },
                    styles: { fontSize: 8, cellPadding: 2, halign: 'center' },
                    margin: { left: 14 }
                });

                startY = doc.lastAutoTable.finalY + 15;
            });
        }

        let vrFinanciadoTotal = 0, vrTotalParcelas = 0, vrTotalRecebido = 0, vrPendente = 0;
        let qtdPagas = 0, qtdAbertas = 0;

        dadosContratosGlobais.contratos.forEach(c => {
            vrFinanciadoTotal += parseFloat(c.Valor || 0);
            if (c.parcelas) {
                c.parcelas.forEach(p => {
                    const valorParc = parseFloat(p.Valor || 0);
                    vrTotalParcelas += valorParc;
                    if (p.DtPagamento) {
                        vrTotalRecebido += parseFloat(p.ValorPago || valorParc);
                        qtdPagas++;
                    } else {
                        vrPendente += valorParc;
                        qtdAbertas++;
                    }
                });
            }
        });

        const finalYPos = doc.lastAutoTable ? doc.lastAutoTable.finalY + 10 : startY + 10;
        
        doc.setFontSize(10);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(44, 62, 80);
        doc.text("RESUMO GERAL DO CLIENTE", 14, finalYPos - 2);

        doc.autoTable({
            startY: finalYPos,
            head: [['VR FINANCIADO TOTAL', 'VR TOTAL CONTRATOS', 'VR TOTAL RECEBIDO', 'VR PENDENTE', 'QTD PAGAS', 'QTD ABERTAS']],
            body: [[
                `R$ ${vrFinanciadoTotal.toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`,
                `R$ ${vrTotalParcelas.toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`,
                `R$ ${vrTotalRecebido.toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`,
                `R$ ${vrPendente.toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`,
                qtdPagas.toString(),
                qtdAbertas.toString()
            ]],
            theme: 'grid',
            headStyles: { fillColor: [44, 62, 80], textColor: [255, 255, 255], halign: 'center' },
            styles: { fontSize: 8, cellPadding: 3, halign: 'center', fontStyle: 'bold' },
            margin: { left: 14 }
        });
        
        doc.save(`Relatorio_Contratos_${nomeCliente.split(' ')[0]}.pdf`);
    } catch (e) {
        alert('Erro ao gerar relatório em PDF.');
        console.error(e);
    }
}

// ===================================================================================
// TELA "MINHA PRODUÇÃO" (RELATÓRIO DE COMISSIONAMENTO)
// ===================================================================================

/**
 * Abre e reseta a tela de "Minha Produção", voltando ao passo de filtros.
 */
function abrirFiltrosProducao() {
    document.getElementById('step-filtros-producao').classList.remove('d-none');
    document.getElementById('step-relatorio-producao').classList.add('d-none');
    
    document.getElementById('data-inicio').value = '';
    document.getElementById('data-fim').value = '';
    
    showView('producao');
    
    // Ajusta o link ativo no menu manualmente
    document.querySelectorAll('.nav-link').forEach(link => link.classList.remove('active'));
    const navLink = document.querySelector('a[onclick="abrirFiltrosProducao()"]');
    if (navLink) navLink.classList.add('active');
}

let dataInicioGlobal = '';
let dataFimGlobal = '';

/**
 * Busca os dados de produção na API com base nos filtros de data e permissão.
 */
async function gerarRelatorioProducao() {
    const dataInicio = document.getElementById('data-inicio').value;
    const dataFim = document.getElementById('data-fim').value;
    
    if (!dataInicio || !dataFim) {
        alert('Preencha as datas inicial e final.');
        return;
    }

    const btn = document.querySelector('#step-filtros-producao button');
    const originalText = btn.innerHTML;
    btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Gerando...';
    btn.disabled = true;

    try {
        const currentUser = JSON.parse(localStorage.getItem(CURRENT_USER_KEY));
        const queryParams = new URLSearchParams({
            dataInicio, dataFim,
            role: currentUser.role,
            id: currentUser.id,
            codGrupo: currentUser.codGrupo || ''
        });

        const response = await fetch(`http://localhost:3000/api/producao?${queryParams}`);
        const data = await response.json();

        if (!data.sucesso) {
            alert('Erro: ' + data.erro);
            return;
        }

        dataInicioGlobal = dataInicio;
        dataFimGlobal = dataFim;
        renderizarProducao(data.dados, dataInicio, dataFim);

        document.getElementById('step-filtros-producao').classList.add('d-none');
        document.getElementById('step-relatorio-producao').classList.remove('d-none');
    } catch (e) {
        alert('Erro de conexão ao buscar produção.');
    } finally {
        btn.innerHTML = originalText;
        btn.disabled = false;
    }
}

/**
 * Renderiza o relatório de produção na tela, agrupando os dados por corretor.
 * @param {Array} dados - O array de dados de produção vindo da API.
 * @param {string} dataInicio - A data de início do relatório.
 * @param {string} dataFim - A data final do relatório.
 */
async function renderizarProducao(dados, dataInicio, dataFim) {
    dadosProducaoGlobais = dados;
    const dtIniFmt = new Date(dataInicio + 'T00:00:00').toLocaleDateString('pt-BR');
    const dtFimFmt = new Date(dataFim + 'T00:00:00').toLocaleDateString('pt-BR');
    
    const resEmpresa = await fetch('http://localhost:3000/api/empresa');
    const empresa = await resEmpresa.json();
    
    document.getElementById('print-producao-logo').innerText = empresa.NOME || "SCPWeb";
    document.getElementById('print-producao-empresa').innerText = `${empresa.NOME || "EMPRESA"} - SCPWEB`;
    document.getElementById('print-producao-periodo').innerText = `Relatorio de Comissionamento por Agente - Periodo de: ${dtIniFmt} Ate: ${dtFimFmt}`;
    document.getElementById('print-producao-endereco').innerText = `Empresa: ${empresa.RAZAOSOCIAL || "EMPRESA"} - ${empresa.CIDADE || "CIDADE"} - ${empresa.ESTADO || "UF"}`;
    document.getElementById('print-producao-emissao').innerText = `Emissão: ${new Date().toLocaleString('pt-BR')}`;

    const agrupado = {};
    let totalGeralFinanciado = 0, totalGeralValorTotal = 0, totalGeralComissao = 0;

    dados.forEach(d => {
        if (!agrupado[d.CodCorretor]) agrupado[d.CodCorretor] = { nome: d.NomCorretor, codigo: d.CodCorretor, operacoes: [], totalFinanciado: 0, totalValorTotal: 0, totalComissao: 0 };
        agrupado[d.CodCorretor].operacoes.push(d);
        const valFin = parseFloat(d.ValorFinanciado || 0);
        const valTot = parseFloat(d.ValorTotal || 0);
        const com = parseFloat(d.Comissao || 0);
        agrupado[d.CodCorretor].totalFinanciado += valFin;
        agrupado[d.CodCorretor].totalValorTotal += valTot;
        agrupado[d.CodCorretor].totalComissao += com;
        totalGeralFinanciado += valFin;
        totalGeralValorTotal += valTot;
        totalGeralComissao += com;
    });

    const containerDash = document.getElementById('producao-dashboard-content');
    const containerPrint = document.getElementById('conteudo-relatorio');
    
    let htmlDash = `<div class="row g-4 mb-4"><div class="col-md-4"><div class="card bg-white border-0 shadow-sm h-100"><div class="card-body d-flex flex-column justify-content-center"><h6 class="text-muted mb-2"><i class="bi bi-graph-up-arrow text-primary me-2"></i>Vol. Financiado (Crédito)</h6><h3 class="fw-bold text-dark mb-0">R$ ${totalGeralFinanciado.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</h3></div></div></div><div class="col-md-4"><div class="card bg-white border-0 shadow-sm h-100"><div class="card-body d-flex flex-column justify-content-center"><h6 class="text-muted mb-2"><i class="bi bi-graph-up-arrow text-primary me-2"></i>Vol. Total (Parcelas)</h6><h3 class="fw-bold text-primary mb-0">R$ ${totalGeralValorTotal.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</h3></div></div></div><div class="col-md-4"><div class="card bg-white border-0 shadow-sm h-100"><div class="card-body d-flex flex-column justify-content-center"><h6 class="text-muted mb-2"><i class="bi bi-cash-coin text-success me-2"></i>Comissão Total</h6><h3 class="fw-bold text-success mb-0">R$ ${totalGeralComissao.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</h3></div></div></div></div>`;
    let htmlPrint = '';

    for (const cod in agrupado) {
        const ag = agrupado[cod];
        let trsDash = '', trsPrint = '';
        
        ag.operacoes.forEach(op => {
            const dtAceite = op.Aceite ? new Date(op.Aceite).toLocaleDateString('pt-BR', {timeZone: 'UTC'}) : '';
            const valFinFmt = parseFloat(op.ValorFinanciado).toLocaleString('pt-BR', {minimumFractionDigits: 2});
            const valTotFmt = parseFloat(op.ValorTotal).toLocaleString('pt-BR', {minimumFractionDigits: 2});
            const comFmt = parseFloat(op.Comissao).toLocaleString('pt-BR', {minimumFractionDigits: 2});
            
            trsDash += `<tr><td><strong>${op.Operacao || ''}</strong></td><td>${dtAceite}</td><td>${op.Codigo || ''}</td><td>${op.Cliente || ''}</td><td class="text-end">${valFinFmt}</td><td class="text-end text-primary fw-bold">${valTotFmt}</td><td class="text-center">${op.NTit || ''}</td><td class="text-center"><span class="badge bg-light text-dark border">${op.Mod || ''}</span></td><td class="text-end text-success fw-bold">${comFmt}</td></tr>`;
            trsPrint += `<tr><td class="text-center">${op.Operacao || ''}</td><td class="text-center">${dtAceite}</td><td class="text-center">${op.Codigo || ''}</td><td class="text-start">${op.Cliente || ''}</td><td class="text-end">${valFinFmt}</td><td class="text-end">${valTotFmt}</td><td class="text-center">${op.NTit || ''}</td><td class="text-center">${op.Mod || ''}</td><td class="text-end">${comFmt}</td></tr>`;
        });

        htmlDash += `
            <div class="card border-0 shadow-sm mb-4">
                <div class="card-header bg-white py-3 d-flex justify-content-between align-items-center">
                    <h5 class="mb-0"><i class="bi bi-person-badge text-primary me-2"></i>Agente: ${ag.nome} (Cód: ${ag.codigo})</h5>
                    <span class="badge bg-light text-dark border">${ag.operacoes.length} registros</span>
                </div>
                <div class="table-responsive">
                    <table class="table table-hover align-middle mb-0">
                        <thead class="table-light text-secondary">
                            <tr><th>Operação</th><th>Aceite</th><th>Código</th><th>Cliente</th><th class="text-end">Vl. Financiado</th><th class="text-end">Vl. Total</th><th class="text-center">N. Tit.</th><th class="text-center">Mod</th><th class="text-end">Comissão</th></tr>
                        </thead>
                        <tbody>${trsDash}</tbody>
                        <tfoot class="table-light fw-bold">
                            <tr><td colspan="4" class="text-end text-muted">TOTAL DO AGENTE:</td><td class="text-end text-dark fs-6">${ag.totalFinanciado.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</td><td class="text-end text-primary fs-6">${ag.totalValorTotal.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</td><td colspan="2"></td><td class="text-end text-success fs-6">${ag.totalComissao.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</td></tr>
                        </tfoot>
                    </table>
                </div>
            </div>`;

        htmlPrint += `
            <div class="border border-dark mb-3" style="page-break-inside: avoid;">
                <div class="bg-light text-center fw-bold py-1 border-bottom border-dark">Código: ${ag.codigo} - Agente: ${ag.nome}</div>
                <div class="bg-white text-center fw-bold py-1">Comissão Sobre Operações</div>
            </div>
            <table class="table table-sm table-bordered border-dark align-middle mb-4" style="font-size: 0.85rem; page-break-inside: auto;">
                <thead class="table-light text-center align-middle">
                    <tr><th>Operação</th><th>Aceite</th><th>Código</th><th class="text-start">Cliente</th><th>Vl. Financiado</th><th>Vl. Total</th><th>N. Tit.</th><th>Mod</th><th>Comissão</th></tr>
                </thead>
                <tbody>${trsPrint}</tbody>
                <tfoot class="fw-bold border-dark">
                    <tr><td colspan="4" class="text-center bg-light">TOTAL</td><td class="text-end bg-light">${ag.totalFinanciado.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</td><td class="text-end bg-light">${ag.totalValorTotal.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</td><td colspan="2" class="bg-light"></td><td class="text-end bg-light">${ag.totalComissao.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</td></tr>
                </tfoot>
            </table>`;
    }

    if (dados.length === 0) {
        htmlDash = `<div class="alert alert-info shadow-sm"><i class="bi bi-info-circle me-2"></i>Nenhuma produção aprovada encontrada para este período.</div>`;
        htmlPrint = `<div class="text-center my-5 fw-bold">Nenhuma produção aprovada encontrada para este período.</div>`;
    } else {
        htmlPrint += `
            <div class="d-flex justify-content-between fw-bold border border-dark p-2 mt-4 bg-light" style="font-size: 0.9rem; page-break-inside: avoid;">
                <div style="width: 45%; text-align: right; padding-right: 20px;">TOTAL GERAL:</div>
                <div style="width: 15%; text-align: right;">${totalGeralFinanciado.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</div>
                <div style="width: 15%; text-align: right;">${totalGeralValorTotal.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</div>
                <div style="width: 10%;"></div>
                <div style="width: 15%; text-align: right;">${totalGeralComissao.toLocaleString('pt-BR', {minimumFractionDigits: 2})}</div>
            </div>`;
    }

    containerDash.innerHTML = htmlDash;
    containerPrint.innerHTML = htmlPrint;
}

/**
 * Gera e faz o download de um relatório de produção em PDF.
 * Utiliza a biblioteca jsPDF com o plugin autoTable.
 */
async function exportarProducaoPDF() {
    const btn = document.querySelector('button[onclick="exportarProducaoPDF()"]');
    if(btn) {
        btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Gerando...';
        btn.disabled = true;
    }

    try {
        const resEmpresa = await fetch('http://localhost:3000/api/empresa');
        const empresa = await resEmpresa.json();

        const { jsPDF } = window.jspdf;
        const doc = new jsPDF('landscape');
        
        const dtIniFmt = new Date(dataInicioGlobal + 'T00:00:00').toLocaleDateString('pt-BR');
        const dtFimFmt = new Date(dataFimGlobal + 'T00:00:00').toLocaleDateString('pt-BR');

        doc.setFontSize(14);
        doc.setFont("helvetica", "bold");
        doc.text(`${empresa.NOME || "EMPRESA"} - SCPWEB`, 148, 15, { align: "center" });
        
        doc.setFontSize(10);
        doc.text(`Relatório de Comissionamento por Agente - Período de: ${dtIniFmt} Até: ${dtFimFmt}`, 148, 22, { align: "center" });
        doc.text(`Empresa: ${empresa.RAZAOSOCIAL || "EMPRESA"} - ${empresa.CIDADE || "CIDADE"} - ${empresa.ESTADO || "UF"}`, 148, 28, { align: "center" });
        
        doc.setFontSize(8);
        doc.setFont("helvetica", "normal");
        doc.text(`Emissão: ${new Date().toLocaleString('pt-BR')}`, 280, 20, { align: "right" });
    
        doc.setLineWidth(0.5);
        doc.line(14, 32, 283, 32);

        let startY = 38;
        const agrupado = {};
        dadosProducaoGlobais.forEach(d => {
            if (!agrupado[d.CodCorretor]) agrupado[d.CodCorretor] = { nome: d.NomCorretor, codigo: d.CodCorretor, operacoes: [], totalFinanciado: 0, totalValorTotal: 0, totalComissao: 0 };
            agrupado[d.CodCorretor].operacoes.push(d);
            agrupado[d.CodCorretor].totalFinanciado += parseFloat(d.ValorFinanciado || 0);
            agrupado[d.CodCorretor].totalValorTotal += parseFloat(d.ValorTotal || 0);
            agrupado[d.CodCorretor].totalComissao += parseFloat(d.Comissao || 0);
        });

        for (const cod in agrupado) {
            const ag = agrupado[cod];
            
            doc.setFillColor(41, 128, 185); // Azul
            doc.rect(14, startY, 269, 7, 'F');
            doc.setFontSize(9);
            doc.setFont("helvetica", "bold");
            doc.setTextColor(255, 255, 255);
            doc.text(`Código: ${ag.codigo} - Agente: ${ag.nome}`, 148, startY + 5, { align: "center" });

            const bodyData = ag.operacoes.map(op => [
                op.Operacao || '-',
                op.Aceite ? new Date(op.Aceite).toLocaleDateString('pt-BR', {timeZone: 'UTC'}) : '-',
                op.Codigo || '-',
                op.Cliente || '-',
                `R$ ${parseFloat(op.ValorFinanciado).toLocaleString('pt-BR', {minimumFractionDigits: 2})}`,
                `R$ ${parseFloat(op.ValorTotal).toLocaleString('pt-BR', {minimumFractionDigits: 2})}`,
                op.NTit || '-',
                op.Mod || '-',
                `R$ ${parseFloat(op.Comissao).toLocaleString('pt-BR', {minimumFractionDigits: 2})}`
            ]);

            doc.autoTable({
                startY: startY + 7,
                head: [['Operação', 'Aceite', 'Código', 'Cliente', 'Vl. Financiado', 'Vl. Total', 'N. Tit.', 'Mod', 'Comissão']],
                body: bodyData,
                theme: 'grid',
                headStyles: { fillColor: [236, 240, 241], textColor: [44, 62, 80], halign: 'center' },
                styles: { fontSize: 8, cellPadding: 2, halign: 'center' },
                columnStyles: { 3: { halign: 'left' }, 4: { halign: 'right' }, 5: { halign: 'right', fontStyle: 'bold' }, 8: { halign: 'right', fontStyle: 'bold' } },
                foot: [['', '', '', 'TOTAL DO AGENTE:', `R$ ${ag.totalFinanciado.toLocaleString('pt-BR', {minimumFractionDigits: 2})}`, `R$ ${ag.totalValorTotal.toLocaleString('pt-BR', {minimumFractionDigits: 2})}`, '', '', `R$ ${ag.totalComissao.toLocaleString('pt-BR', {minimumFractionDigits: 2})}`]],
                footStyles: { fillColor: [236, 240, 241], textColor: [44, 62, 80], fontStyle: 'bold' }
            });
            
            startY = doc.lastAutoTable.finalY + 10;
        }
        
        doc.save(`Relatorio_Comissionamento_${dataInicioGlobal}.pdf`);
    } catch (e) {
        alert('Erro ao gerar relatório.');
        console.error(e);
    } finally {
        if(btn) {
            btn.innerHTML = '<i class="bi bi-file-earmark-pdf me-1"></i> Exportar PDF';
            btn.disabled = false;
        }
    }
}

// ===================================================================================
// TELA "CONTRATOS POR PARCELAS" (ESTEIRA DE RENOVAÇÃO)
// ===================================================================================

/**
 * Abre e reseta a tela de "Contratos por Parcelas".
 */
function abrirContratosParcelas() {
    document.getElementById('filtro-qtd-parcelas').value = '2';
    const tbody = document.getElementById('tbody-contratos-parcelas');
    if(tbody) tbody.innerHTML = '<tr><td colspan="9" class="text-center text-muted py-4">Faça uma consulta para visualizar os contratos.</td></tr>';
    
    showView('contratos-parcelas');
    
    document.querySelectorAll('.nav-link').forEach(link => link.classList.remove('active'));
    const navLink = document.querySelector('a[onclick="abrirContratosParcelas()"]');
    if (navLink) navLink.classList.add('active');
}

/**
 * Busca na API os contratos que estão próximos de serem quitados,
 * com base no número de parcelas restantes.
 */
async function buscarContratosParcelas() {
    const qtdInput = document.getElementById('filtro-qtd-parcelas').value;
    const limit = parseInt(qtdInput) || 2;
    
    const btn = document.querySelector('#contratos-parcelas-view button');
    const origTxt = btn.innerHTML;
    btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Consultando...';
    btn.disabled = true;

    try {
        const currentUser = JSON.parse(localStorage.getItem(CURRENT_USER_KEY));
        const queryParams = new URLSearchParams({ limit, role: currentUser.role, id: currentUser.id, codGrupo: currentUser.codGrupo || '' });

        const res = await fetch(`http://localhost:3000/api/contratos-por-parcelas?${queryParams}`);
        const data = await res.json();
        
        const tbody = document.getElementById('tbody-contratos-parcelas');
        tbody.innerHTML = '';
        
        dadosRenovacaoGlobais = data.sucesso ? data.dados : [];
        
        if (!data.sucesso) {
            alert(data.erro || 'Erro ao buscar dados.');
            return;
        }
        
        if (data.dados.length === 0) {
            tbody.innerHTML = `<tr><td colspan="9" class="text-center text-muted py-4">Nenhum contrato encontrado faltando ${limit} parcela(s) ou menos.</td></tr>`;
            return;
        }

        data.dados.forEach(c => {
            const cpfFmt = c.CpfCliente ? c.CpfCliente.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : '-';
            const valFmt = `R$ ${parseFloat(c.Valor || 0).toLocaleString('pt-BR', {minimumFractionDigits: 2})}`;
            
            let telefones = [];
            if (c.Tel_Whatsapp) telefones.push(`<i class="bi bi-whatsapp text-success me-1"></i>${c.Tel_Whatsapp}`);
            if (c.Tel_Familiar && c.Tel_Familiar !== c.Tel_Whatsapp) telefones.push(`<i class="bi bi-telephone text-secondary me-1"></i>${c.Tel_Familiar}`);
            const telsFmt = telefones.join('<br>') || '-';

            tbody.innerHTML += `<tr><td><strong>${c.Numero}</strong></td><td>${c.NomCliente}</td><td>${cpfFmt}</td><td class="text-nowrap"><small>${telsFmt}</small></td><td class="text-center fw-bold text-danger">${c.ParcelasRestantes}</td><td class="text-center">${c.QParcela}</td><td class="text-end">${valFmt}</td><td>${c.NomCorretor}</td><td><span class="badge bg-secondary">${c.NomSituacao || '-'}</span></td></tr>`;
        });
        
    } catch(e) { alert('Erro de conexão ao buscar contratos por parcelas.'); } 
    finally { btn.innerHTML = origTxt; btn.disabled = false; }
}

/**
 * Gera e faz o download de um relatório em PDF com a lista de contratos
 * elegíveis para renovação.
 */
async function gerarRelatorioRenovacaoPDF() {
    if (!dadosRenovacaoGlobais || dadosRenovacaoGlobais.length === 0) {
        alert('Nenhum dado para exportar. Faça uma consulta primeiro.');
        return;
    }

    try {
        const resEmpresa = await fetch('http://localhost:3000/api/empresa');
        const empresa = await resEmpresa.json();

        const { jsPDF } = window.jspdf;
        const doc = new jsPDF('landscape');
        
        const dataEmissao = new Date().toLocaleString('pt-BR');

        doc.setFontSize(14);
        doc.setFont("helvetica", "bold");
        doc.text(`${empresa.NOME || "EMPRESA"} - SCPWEB`, doc.internal.pageSize.width / 2, 15, { align: "center" });
        doc.setFontSize(10);
        doc.text(`Relatório de Contratos a Vencer (Esteira de Renovação)`, doc.internal.pageSize.width / 2, 22, { align: "center" });
        
        doc.setFontSize(8);
        doc.setFont("helvetica", "normal");
        doc.text(`Emissão: ${dataEmissao}`, doc.internal.pageSize.width - 15, 15, { align: "right" });
        
        doc.setLineWidth(0.5);
        doc.line(14, 28, doc.internal.pageSize.width - 14, 28);

        const bodyTabela = dadosRenovacaoGlobais.map(c => {
            let telefones = [];
            if (c.Tel_Whatsapp) telefones.push(c.Tel_Whatsapp);
            if (c.Tel_Familiar && c.Tel_Familiar !== c.Tel_Whatsapp) telefones.push(c.Tel_Familiar);
            const telsFmt = telefones.join(' / ') || '-';
            const cpfFmt = c.CpfCliente ? c.CpfCliente.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4") : '-';
            const valFmt = `R$ ${parseFloat(c.Valor || 0).toLocaleString('pt-BR', {minimumFractionDigits: 2})}`;

            return [
                c.Numero,
                c.NomCliente,
                cpfFmt,
                telsFmt,
                c.ParcelasRestantes.toString(),
                c.QParcela.toString(),
                valFmt,
                c.NomCorretor
            ];
        });

        doc.autoTable({
            startY: 35,
            head: [['Contrato', 'Cliente', 'CPF', 'Contatos', 'Restantes', 'Total', 'Vl. Financiado', 'Corretor']],
            body: bodyTabela,
            theme: 'striped',
            headStyles: { fillColor: [41, 128, 185], textColor: 255, halign: 'center' },
            styles: { fontSize: 8, cellPadding: 3 },
            columnStyles: { 0: { halign: 'center' }, 2: { halign: 'center' }, 4: { halign: 'center', fontStyle: 'bold', textColor: [220, 53, 69] }, 5: { halign: 'center' }, 6: { halign: 'right' } }
        });

        doc.save(`Relatorio_Renovacao_${new Date().getTime()}.pdf`);
    } catch (e) {
        alert('Erro ao gerar relatório em PDF.');
        console.error(e);
    }
}

// ===================================================================================
// TELA "MINHA EQUIPE"
// ===================================================================================

/**
 * Filtra a tabela de membros da equipe com base no nome digitado.
 */
function filtrarEquipe() {
    const termoBusca = document.getElementById('busca-equipe').value.toLowerCase();
    const linhasTabela = document.querySelectorAll('#tabela-equipe tbody tr');

    linhasTabela.forEach(linha => {
        // O nome do corretor está dentro da tag h6 na primeira coluna
        const nomeCorretor = linha.querySelector('h6');
        if (!nomeCorretor) return;
        
        linha.style.display = nomeCorretor.textContent.toLowerCase().includes(termoBusca) ? '' : 'none';
    });
}

/**
 * Carrega os dados da equipe (subcorretores e suas produções) da API e renderiza na tela.
 */
async function carregarEquipe() {
    const currentUser = JSON.parse(localStorage.getItem(CURRENT_USER_KEY));
    if (!currentUser || currentUser.role !== 'CORRETOR' || !currentUser.codGrupo) return;

    try {
        let mesAno = document.getElementById('filtro-mes-equipe').value;
        let mes, ano;
        if (mesAno) {
            [ano, mes] = mesAno.split('-');
        } else {
            const hoje = new Date();
            mes = hoje.getMonth() + 1;
            ano = hoje.getFullYear();
            document.getElementById('filtro-mes-equipe').value = `${ano}-${mes.toString().padStart(2, '0')}`;
        }

        const res = await fetch(`http://localhost:3000/api/equipe/${currentUser.codGrupo}?mes=${mes}&ano=${ano}`);
        const equipe = await res.json();
        
        dadosEquipeGlobais = equipe; // Guarda para usar nos relatórios
        
        let membrosAtivos = equipe.length;
        let propostasEquipe = 0;
        let producaoEquipe = 0;

        const tbody = document.getElementById('tbody-equipe');
        if (tbody) tbody.innerHTML = '';

        equipe.forEach(m => {
            propostasEquipe += m.QtdAprovadas;
            producaoEquipe += parseFloat(m.TotalVendido || 0);

            const partesNome = m.NomCorretor.trim().split(' ');
            let iniciais = partesNome[0].charAt(0);
            if (partesNome.length > 1) iniciais += partesNome[partesNome.length - 1].charAt(0);
            iniciais = iniciais.toUpperCase();
            
            const valorFmt = `R$ ${parseFloat(m.TotalVendido || 0).toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
            
            const taxaConversao = m.QtdTotal > 0 ? Math.round((m.QtdAprovadas / m.QtdTotal) * 100) : 0;
            const conversaoColor = taxaConversao >= 50 ? 'text-success' : (taxaConversao > 0 ? 'text-warning' : 'text-danger');

            const colors = ['bg-primary', 'bg-success', 'bg-info', 'bg-warning text-dark', 'bg-secondary'];
            const colorClass = colors[m.Codigo % colors.length];

            if (tbody) {
                tbody.innerHTML += `
                    <tr>
                        <td>
                            <div class="d-flex align-items-center">
                                <div class="${colorClass} text-white rounded-circle d-flex align-items-center justify-content-center me-3 fw-bold" style="width: 40px; height: 40px;">${iniciais}</div>
                                <div>
                                    <h6 class="mb-0">${m.NomCorretor}</h6>
                                    <small class="text-muted">${m.Login || ''}</small>
                                </div>
                            </div>
                        </td>
                        <td>${m.Codigo}</td>
                        <td><span class="badge bg-success">Ativo</span></td>
                        <td class="text-center fw-bold ${conversaoColor}">${taxaConversao}% <small class="text-muted fw-normal">(${m.QtdAprovadas}/${m.QtdTotal})</small></td>
                        <td class="text-end fw-bold text-success">${valorFmt}</td>
                        <td class="text-end">
                            <button class="btn btn-sm btn-outline-primary" title="Ver Produção" onclick="abrirDetalheSubcorretor('${m.NomCorretor.replace(/'/g, "\\'")}', '${m.Codigo}', '${valorFmt}', 'Ativo', '${iniciais}', '${colorClass}', 'bg-success')"><i class="bi bi-graph-up"></i></button>
                            <button class="btn btn-sm btn-outline-secondary" title="Editar Cadastro" disabled><i class="bi bi-pencil"></i></button>
                        </td>
                    </tr>
                `;
            }
        });

        if (equipe.length === 0 && tbody) {
            tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted py-4">Nenhum subcorretor encontrado na sua equipe neste período.</td></tr>';
        }

        const kpiMembros = document.getElementById('equipe-kpi-membros');
        if (kpiMembros) kpiMembros.innerText = membrosAtivos;
        
        const kpiPropostas = document.getElementById('equipe-kpi-propostas');
        if (kpiPropostas) kpiPropostas.innerText = propostasEquipe;

        const kpiProducao = document.getElementById('equipe-kpi-producao');
        if (kpiProducao) kpiProducao.innerText = `R$ ${producaoEquipe.toLocaleString('pt-BR', {minimumFractionDigits: 2})}`;

    } catch (e) {
        console.error('Erro ao carregar equipe:', e);
    }
}

/**
 * Gera um relatório da equipe em PDF, podendo ser sintético (resumo) ou analítico (detalhado).
 * @param {('sintetico'|'analitico')} tipo - O tipo de relatório a ser gerado.
 */
async function gerarRelatorioEquipe(tipo) {
    if (!dadosEquipeGlobais || dadosEquipeGlobais.length === 0) {
        alert('Nenhum dado para exportar. Faça uma busca no mês desejado primeiro.');
        return;
    }

    const mesAno = document.getElementById('filtro-mes-equipe').value;
    const [ano, mes] = mesAno.split('-');

    try {
        const resEmpresa = await fetch('http://localhost:3000/api/empresa');
        const empresa = await resEmpresa.json();

        const { jsPDF } = window.jspdf;
        const doc = new jsPDF(tipo === 'analitico' ? 'portrait' : 'landscape');
        
        const dataEmissao = new Date().toLocaleString('pt-BR');

        doc.setFontSize(14);
        doc.setFont("helvetica", "bold");
        doc.text(`${empresa.NOME || "EMPRESA"} - SCPWEB`, doc.internal.pageSize.width / 2, 15, { align: "center" });
        doc.setFontSize(10);
        doc.text(`Relatório ${tipo === 'sintetico' ? 'Sintético (Resumo)' : 'Analítico (Detalhado)'} da Equipe - Período: ${mes}/${ano}`, doc.internal.pageSize.width / 2, 22, { align: "center" });
        
        doc.setFontSize(8);
        doc.setFont("helvetica", "normal");
        doc.text(`Emissão: ${dataEmissao}`, doc.internal.pageSize.width - 15, 15, { align: "right" });
        
        doc.setLineWidth(0.5);
        doc.line(14, 28, doc.internal.pageSize.width - 14, 28);

        let startY = 35;

        if (tipo === 'sintetico') {
            const bodySintetico = dadosEquipeGlobais.map(m => {
                const taxaConversao = m.QtdTotal > 0 ? Math.round((m.QtdAprovadas / m.QtdTotal) * 100) : 0;
                return [
                    m.Codigo,
                    m.NomCorretor,
                    'Ativo',
                    `${taxaConversao}% (${m.QtdAprovadas}/${m.QtdTotal})`,
                    `R$ ${parseFloat(m.TotalVendido || 0).toLocaleString('pt-BR', {minimumFractionDigits: 2})}`
                ];
            });

            doc.autoTable({
                startY: startY,
                head: [['Código', 'Subcorretor', 'Status', 'Conversão (Aprov/Total)', 'Produção Aprovada (Mês)']],
                body: bodySintetico,
                theme: 'striped',
                headStyles: { fillColor: [41, 128, 185], textColor: 255, halign: 'center' },
                styles: { fontSize: 8, cellPadding: 3 },
                columnStyles: { 0: { halign: 'center'}, 2: { halign: 'center' }, 3: { halign: 'center' }, 4: { halign: 'right', fontStyle: 'bold' } }
            });
        } else {
            // Analítico
            for (const m of dadosEquipeGlobais) {
                if (startY > doc.internal.pageSize.height - 40) {
                    doc.addPage();
                    startY = 20;
                }

                const taxaConversao = m.QtdTotal > 0 ? Math.round((m.QtdAprovadas / m.QtdTotal) * 100) : 0;

                doc.setFontSize(10);
                doc.setFont("helvetica", "bold");
                doc.setTextColor(41, 128, 185);
                doc.text(`Subcorretor: ${m.NomCorretor} (Cód: ${m.Codigo}) | Conversão: ${taxaConversao}% | Produção Aprovada: R$ ${parseFloat(m.TotalVendido || 0).toLocaleString('pt-BR', {minimumFractionDigits: 2})}`, 14, startY);
                
                // Puxa as propostas do subcorretor na API para listar as linhas da tabela
                const resProp = await fetch(`http://localhost:3000/api/propostas/${m.Codigo}`);
                const propostas = await resProp.json();

                const propostasFiltradas = propostas.filter(p => {
                    if (!p.DtProposta) return false;
                    const dataProp = new Date(p.DtProposta);
                    return (dataProp.getUTCMonth() + 1) === parseInt(mes) && dataProp.getUTCFullYear() === parseInt(ano);
                });

                const bodyPropostas = propostasFiltradas.map(p => [
                    p.Numero,
                    p.NomAssociado,
                    p.DtProposta ? new Date(p.DtProposta).toLocaleDateString('pt-BR', {timeZone: 'UTC'}) : '-',
                    `R$ ${parseFloat(p.ValorProposta || 0).toLocaleString('pt-BR', {minimumFractionDigits: 2})}`,
                    p.NomStatus
                ]);

                doc.autoTable({
                    startY: startY + 4,
                    head: [['Nº Proposta', 'Cliente', 'Data de Envio', 'Valor Pretendido', 'Status']],
                    body: bodyPropostas.length > 0 ? bodyPropostas : [['-', 'Nenhuma proposta encontrada neste mês', '-', '-', '-']],
                    theme: 'striped',
                    headStyles: { fillColor: [236, 240, 241], textColor: [44, 62, 80], halign: 'center' },
                    styles: { fontSize: 8, cellPadding: 2, halign: 'center' },
                    columnStyles: { 1: { halign: 'left' }, 3: { halign: 'right' }, 4: { halign: 'center' } }
                });
                
                startY = doc.lastAutoTable.finalY + 15;
            }
        }
        
        // Tabela de Total Geral (Usada tanto no sintético quanto no analítico)
        const totalProd = dadosEquipeGlobais.reduce((acc, curr) => acc + parseFloat(curr.TotalVendido || 0), 0);
        const totalAprov = dadosEquipeGlobais.reduce((acc, curr) => acc + parseInt(curr.QtdAprovadas || 0), 0);
        const totalEnv = dadosEquipeGlobais.reduce((acc, curr) => acc + parseInt(curr.QtdTotal || 0), 0);
        const convGeral = totalEnv > 0 ? Math.round((totalAprov / totalEnv) * 100) : 0;

        const finalYPos = doc.lastAutoTable ? doc.lastAutoTable.finalY + 10 : startY + 10;
        
        doc.setFontSize(10);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(44, 62, 80);
        doc.text("RESUMO GERAL DA EQUIPE", 14, finalYPos - 2);

        doc.autoTable({
            startY: finalYPos,
            head: [['QTD SUBCORRETORES', 'TOTAL PROPOSTAS ENVIADAS', 'TOTAL PROPOSTAS APROVADAS', 'CONVERSÃO GERAL', 'PRODUÇÃO TOTAL APROVADA']],
            body: [[
                dadosEquipeGlobais.length.toString(),
                totalEnv.toString(),
                totalAprov.toString(),
                `${convGeral}%`,
                `R$ ${totalProd.toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`
            ]],
            theme: 'grid',
            headStyles: { fillColor: [44, 62, 80], textColor: [255, 255, 255], halign: 'center' },
            styles: { fontSize: 8, cellPadding: 3, halign: 'center', fontStyle: 'bold' },
            margin: { left: 14 }
        });

        doc.save(`Relatorio_Equipe_${mes}_${ano}.pdf`);
    } catch (e) {
        alert('Erro ao gerar relatório em PDF.');
        console.error(e);
    }
}

/**
 * Exporta os dados da tabela da equipe para um arquivo CSV, que pode ser aberto no Excel.
 */
function exportarEquipeCSV() {
    const tabela = document.getElementById('tabela-equipe');
    if (!tabela) return;

    let csvContent = "data:text/csv;charset=utf-8,\uFEFF"; // Garante que o Excel leia os acentos em português
    const mesAno = document.getElementById('filtro-mes-equipe').value;

    csvContent += "Subcorretor;Codigo;Status;Conversao;Qtd Aprovadas;Qtd Total;Producao\n";

    const linhas = tabela.querySelectorAll('tbody tr');
    
    linhas.forEach(linha => {
        if (linha.cells.length < 6) return;
        
        const nome = linha.querySelector('h6') ? linha.querySelector('h6').innerText : '';
        const codigo = linha.cells[1].innerText;
        const status = linha.cells[2].innerText;
        
        const conversaoCell = linha.cells[3].innerText;
        let conversao = "0%", qtdAprovadas = "0", qtdTotal = "0";
        const match = conversaoCell.match(/(\d+)%\s*\((\d+)\/(\d+)\)/);
        if(match) { conversao = match[1] + '%'; qtdAprovadas = match[2]; qtdTotal = match[3]; }

        const producao = linha.cells[4].innerText.replace('R$ ', '');
        
        csvContent += `"${nome}";"${codigo}";"${status}";"${conversao}";"${qtdAprovadas}";"${qtdTotal}";"${producao}"\n`;
    });

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Equipe_Producao_${mesAno}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

/**
 * Abre a tela de detalhes de um subcorretor, preenchendo seus dados e
 * carregando suas últimas propostas.
 */
async function abrirDetalheSubcorretor(nome, codigo, producao, status, iniciais, corAvatar, badgeClass) {
    document.getElementById('detalhe-sub-nome').innerText = nome;
    document.getElementById('detalhe-sub-codigo').innerText = codigo;
    document.getElementById('detalhe-sub-producao').innerText = producao;
    
    const avatar = document.getElementById('detalhe-sub-avatar');
    avatar.innerText = iniciais;
    avatar.className = `text-white rounded-circle d-flex align-items-center justify-content-center fw-bold ${corAvatar}`;
    
    const statusElem = document.getElementById('detalhe-sub-status');
    statusElem.innerText = status;
    statusElem.className = `badge ${badgeClass}`;
    
    showView('detalhe-subcorretor');

    const tbody = document.getElementById('tbody-detalhe-subcorretor-propostas');
    if (tbody) {
        tbody.innerHTML = '<tr><td colspan="4" class="text-center"><span class="spinner-border spinner-border-sm"></span> Carregando...</td></tr>';
        try {
            const res = await fetch(`http://localhost:3000/api/propostas/${codigo}`);
            const propostas = await res.json();
            
            tbody.innerHTML = '';
            if (propostas.length === 0) {
                tbody.innerHTML = '<tr><td colspan="4" class="text-center text-muted">Nenhuma proposta encontrada.</td></tr>';
            } else {
                propostas.slice(0, 5).forEach(p => {
                    const dataFmt = p.DtProposta ? new Date(p.DtProposta).toLocaleDateString('pt-BR', {timeZone: 'UTC'}) : '';
                    const valorFmt = `R$ ${parseFloat(p.ValorProposta || 0).toLocaleString('pt-BR', {minimumFractionDigits: 2})}`;
                    const badgeClasses = getBadgeClasses(p.NomStatus).join(' ');
                    
                    tbody.innerHTML += `
                        <tr>
                            <td>${p.NomAssociado}</td>
                            <td>${dataFmt}</td>
                            <td class="text-end">${valorFmt}</td>
                            <td><span class="badge ${badgeClasses}">${p.NomStatus}</span></td>
                        </tr>
                    `;
                });
            }
        } catch(e) {
            tbody.innerHTML = '<tr><td colspan="4" class="text-center text-danger">Erro ao carregar propostas.</td></tr>';
        }
    }
}
