const hash = location.hash === '#custom' ? '#custom' : '#nutrition';
location.replace('./main.html' + location.search + hash);
