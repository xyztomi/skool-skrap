if (typeof browser !== 'undefined' && browser.storage) {
  browser.storage.local.get('installation').then(({ installation }) => {
    if (installation) document.getElementById('installation').textContent = 'Firefox ID ' + installation.slice(0, 12)
  })
}
