const params = new URLSearchParams(location.search);
const mode = params.get('mode') || '', name = params.get('name') || '', token = params.get('token') || '';
const title = document.getElementById('title'), description = document.getElementById('description');
const status = document.getElementById('status'), form = document.getElementById('reset-form'), back = document.getElementById('back');
async function post(path, data) {
  const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), cache: 'no-store' });
  const result = await response.json().catch(() => ({})); return { response, result };
}
function finish(message, ok) { status.textContent = message; status.style.color = ok ? '#65d69a' : '#ff858b'; if (ok) back.hidden = false; }
if (!name || !token) {
  title.textContent = 'Ссылка недействительна'; description.textContent = 'Запросите новое письмо в игре.'; finish('В ссылке не хватает данных.', false);
} else if (mode === 'verify') {
  title.textContent = 'Подтверждение почты'; description.textContent = 'Проверяем ссылку для аккаунта ' + name + '...';
  post('/api/account/verify-email', { name, token }).then(({response,result}) => finish(result.message || (response.ok ? 'Почта подтверждена.' : 'Не удалось подтвердить почту.'), response.ok))
    .catch(() => finish('Не удалось подключиться к серверу. Откройте ссылку позже.', false));
} else if (mode === 'reset') {
  title.textContent = 'Новый пароль'; description.textContent = 'Задайте новый пароль для аккаунта ' + name + '. Ссылка действует ограниченное время.';
  form.hidden = false;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const password = document.getElementById('password').value, confirm = document.getElementById('confirm').value, submit = document.getElementById('submit');
    if (password.length < 8 || password.length > 32) { finish('Пароль должен содержать от 8 до 32 символов.', false); return; }
    if (password !== confirm) { finish('Пароли не совпадают.', false); return; }
    submit.disabled = true; status.textContent = 'Сохраняем пароль...';
    try {
      const {response,result} = await post('/api/auth/reset', { name, token, password });
      finish(result.message || 'Не удалось изменить пароль.', response.ok); if (response.ok) form.hidden = true;
    } catch { finish('Не удалось подключиться к серверу. Попробуйте позже.', false); }
    finally { submit.disabled = false; }
  });
} else { title.textContent = 'Ссылка недействительна'; description.textContent = 'Запросите новое письмо в игре.'; finish('Неизвестное действие.', false); }
