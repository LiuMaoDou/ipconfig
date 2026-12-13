const password = document.getElementById('site-password');
const toggle = document.getElementById('toggle-password');
toggle.hidden = false;
toggle.addEventListener('click', () => {
  const show = password.type === 'password';
  password.type = show ? 'text' : 'password';
  toggle.textContent = show ? '隐藏密码' : '显示密码';
});

window.addEventListener('pagehide', () => {
  password.value = '';
  password.type = 'password';
  toggle.textContent = '显示密码';
});
