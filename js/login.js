const API_BASE_URL = 'http://localhost:3000/api';

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('loginForm').addEventListener('submit', realizarLogin);
});

async function realizarLogin(event) {
    // Evita que a página recarregue ao apertar o botão
    if (event) event.preventDefault();

    const loginInput = document.getElementById('username').value.trim();
    const senhaInput = document.getElementById('password').value.trim();
    const errorDiv = document.getElementById('login-error');
    const btnLogin = document.getElementById('btn-login');

    // Validação básica de tela
    if (!loginInput || !senhaInput) {
        mostrarErro('Por favor, preencha o usuário e a senha.');
        return;
    }

    // Coloca o botão no estado de carregamento
    const btnOriginalText = btnLogin.innerHTML;
    btnLogin.innerHTML = '<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Entrando...';
    btnLogin.disabled = true;
    errorDiv.classList.add('d-none'); // Oculta erros anteriores

    try {
        // SIMULAÇÃO DE LOGIN SEM BACKEND (Mock)
        // Simula um delay de rede de 800ms para mostrar o spinner
        await new Promise(resolve => setTimeout(resolve, 800));
        
        // Mock de resposta do banco de dados. 
        let data;
        if (loginInput.toLowerCase() === 'sub') {
            data = { sucesso: true, id: 2, name: 'Roberto (Sub)', role: 'SUBCORRETOR', codGrupo: 100, percentualComissao: 3 };
        } else {
            // Formata o nome para ficar com a primeira letra maiúscula
            const nomeFormatado = loginInput.charAt(0).toUpperCase() + loginInput.slice(1);
            data = { sucesso: true, id: 1, name: nomeFormatado, role: 'CORRETOR', codGrupo: 100, percentualComissao: 5 };
        }

        if (data.sucesso) {
            // O Banco de dados confirmou! Salva os dados para manter o usuário logado
            localStorage.setItem('currentUser', JSON.stringify({
                id: data.id,
                name: data.name,
                role: data.role, // Já vem como 'CORRETOR' ou 'SUBCORRETOR' do Backend
                codGrupo: data.codGrupo, // Identificador da equipe
                percentualComissao: data.percentualComissao // Percentual dinâmico
            }));
            
            // Libera a passagem e redireciona para a tela inicial
            window.location.href = 'index.html';
        } else {
            // Exibe o erro devolvido pela API (ex: "Usuário ou senha inválidos.")
            mostrarErro(data.erro || 'Credenciais inválidas.');
        }
    } catch (error) {
        console.error('Erro de conexão:', error);
        mostrarErro('Falha de conexão com o servidor. O Backend está rodando?');
    } finally {
        // Restaura o botão caso tenha dado erro
        btnLogin.innerHTML = btnOriginalText;
        btnLogin.disabled = false;
    }
}

// Função auxiliar para exibir a caixinha vermelha de erro
function mostrarErro(mensagem) {
    const errorDiv = document.getElementById('login-error');
    errorDiv.innerText = mensagem;
    errorDiv.classList.remove('d-none');
}