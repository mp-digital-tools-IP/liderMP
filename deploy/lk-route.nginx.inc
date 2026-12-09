# Include inside the existing HTTPS server block for the university LK on staging.
location ^~ /api/club/ {
    client_max_body_size 64k;
    proxy_pass http://127.0.0.1:4174/api/;
    proxy_set_header Host $host;
    proxy_set_header Authorization $http_authorization;
    proxy_set_header X-Forwarded-Proto https;
    proxy_read_timeout 30s;
}
location ^~ /club-assets/ {
    alias /opt/polytech-club/dist/client/club-assets/;
    autoindex off;
}
