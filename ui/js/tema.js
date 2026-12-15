/*
 * Theme of the JANO interface: dark (default) or light. Loaded in <head>, so the choice is applied before the page paints.
 * The choice is kept in localStorage under 'jano.tema'. The button with id "tema", if the page has one, switches it
 * and announces the change with the event 'jano:tema' on window.
 */
(function () {
  'use strict';
  var KEY = 'jano.tema', root = document.documentElement;
  function stored() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function apply(theme) { if (theme === 'claro') root.setAttribute('data-tema', 'claro'); else root.removeAttribute('data-tema'); }
  apply(stored());
  document.addEventListener('DOMContentLoaded', function () {
    var button = document.getElementById('tema');
    if (!button) return;
    function label() { button.textContent = root.getAttribute('data-tema') === 'claro' ? 'Modo escuro' : 'Modo claro'; }
    button.addEventListener('click', function () {
      var next = root.getAttribute('data-tema') === 'claro' ? 'escuro' : 'claro';
      root.classList.add('troca');  // colours cross over instead of snapping; see css/jano.css
      setTimeout(function () { root.classList.remove('troca'); }, 320);
      apply(next);
      try { localStorage.setItem(KEY, next); } catch (e) { /* private mode: the choice lasts until the page closes */ }
      label();
      window.dispatchEvent(new Event('jano:tema'));  // what is drawn in script (the orbit view) follows
    });
    label();
  });
})();
