// Example plug-in. Copy this folder, rename it, and change it to make your own app.
registerApp({
  id: 'hello', name: 'Hello PHP (example)', icon: '👋', group: 'Other', desktop: false,
  open() {
    openWin('Hello PHP', '👋', 360, 240, async (b) => {
      b.innerHTML = 'Asking the PHP server…';
      const r = await pluginApi('hello');
      if (r.error) { b.textContent = r.error; return; }
      b.innerHTML = `<h3 style="margin:4px 0">Hello, ${esc(r.user)}! 👋</h3>
        <p>This text came from <b>PHP on the server</b>.</p>
        <p>Server time: ${esc(r.time)}</p>
        <p>You have opened this app <b>${r.visits}</b> time(s). (Saved in your private plug-in folder.)</p>`;
    });
  }
});
