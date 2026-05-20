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
        // Envia as informações via POST para a API do Node.js
        const response = await fetch('http://localhost:3000/api/login', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ login: loginInput, senha: senhaInput })
        });

        const data = await response.json();

        if (response.ok && data.sucesso) {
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