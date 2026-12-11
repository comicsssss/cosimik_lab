// Schermata di accesso: email + link magico.
import { sendMagicLink, consumeRedirectError, skipLogin, AuthError } from '../auth.js';
import { escapeHtml } from '../utils.js';

export async function render(container) {
  const redirectError = consumeRedirectError();

  container.innerHTML = `
    <h1>Accedi</h1>
    <div class="card">
      <p>Scrivi la tua email: ti mando un link per entrare, senza password.
         Così i tuoi allenamenti restano al sicuro e li ritrovi su ogni dispositivo.</p>
      <div id="login-msg" role="status">${redirectError
        ? `<div class="notice error" role="alert">${escapeHtml(redirectError)}</div>` : ''}</div>
      <form id="login-form" novalidate>
        <div class="field">
          <label for="email">Email</label>
          <input id="email" type="email" inputmode="email" autocomplete="email"
                 placeholder="nome@esempio.it" required>
        </div>
        <button class="btn block" type="submit" id="login-btn">Inviami il link</button>
      </form>
    </div>
    <p class="small muted">Dopo aver premuto il pulsante apri l'email e clicca il link,
       <strong>da questo stesso dispositivo</strong>. Se non arriva, controlla anche lo spam.</p>
    <p><button class="btn secondary block" id="skip-btn" type="button">Continua senza accedere (solo su questo dispositivo)</button></p>`;

  const form = container.querySelector('#login-form');
  const msg = container.querySelector('#login-msg');
  const button = container.querySelector('#login-btn');

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const email = container.querySelector('#email').value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      msg.innerHTML = '<div class="notice error" role="alert">Scrivi un indirizzo email valido.</div>';
      return;
    }
    button.disabled = true;
    button.textContent = 'Invio in corso…';
    msg.innerHTML = '';
    try {
      await sendMagicLink(email);
      msg.innerHTML = `<div class="notice"><strong>Controlla la posta.</strong><br>
        Ti ho inviato un'email a ${escapeHtml(email)}. Clicca il link che contiene per entrare.</div>`;
      button.textContent = 'Invia di nuovo il link';
    } catch (err) {
      const text = err instanceof AuthError ? err.message : 'Qualcosa è andato storto. Riprova.';
      msg.innerHTML = `<div class="notice error" role="alert">${escapeHtml(text)}</div>`;
      button.textContent = 'Inviami il link';
    } finally {
      button.disabled = false;
    }
  });

  container.querySelector('#skip-btn').addEventListener('click', () => {
    skipLogin();
    location.hash = '#/home';
  });
}
