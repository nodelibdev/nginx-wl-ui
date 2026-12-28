# nginx-wl-ui

Web UI to manage the nginx IP whitelist file (`/etc/nginx/3rd-wl-ip`),
test the nginx config and reload nginx.

## Architecture

- **Container** (NestJS): reads/writes the whitelist file, keeps backups,
  sends `test` / `reload` commands through a named pipe. Runs unprivileged.
- **Host agent** (systemd, root): reads commands from `/run/nginx-wl/cmd`,
  accepts only `test` and `reload`, writes results to `/run/nginx-wl/results/<id>`.

Every add/remove runs `nginx -t`; on failure the file is rolled back automatically.
Reload always runs `nginx -t` first.

## Host setup

```bash
# Shared group between host and container (gid must match docker-compose.yml)
sudo groupadd -g 2001 nginxwl

# Whitelist directory: writable by the nginxwl group (setgid keeps the group on new files)
sudo mkdir -p /etc/nginx/whitelist
sudo chown root:nginxwl /etc/nginx/whitelist
sudo chmod 2775 /etc/nginx/whitelist
sudo chown root:nginxwl /etc/nginx/whitelist/3rd-wl-ip
sudo chmod 664 /etc/nginx/whitelist/3rd-wl-ip

# Backup directory for the container
sudo mkdir -p /var/lib/nginx-wl-ui/backups
sudo chown 1000:2001 /var/lib/nginx-wl-ui/backups

# Host agent (must run before the container)
sudo install -m 755 host/nginx-wl-agent.sh /usr/local/sbin/
sudo install -m 644 host/nginx-wl-agent.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now nginx-wl-agent

# Container
cp .env.example .env   # then set API_TOKEN
docker compose up -d
```
### Example NGINX config for `APP_PREFIX` deployment

With `APP_PREFIX=nginx-wl`:

```nginx
server {
    ...
    # Trailing slash is required so relative URLs (config.json) resolve under the prefix
    location = /nginx-wl {
        return 301 /nginx-wl/;
    }
    location /nginx-wl/api/ {
        proxy_hide_header Cache-Control;
        add_header Cache-Control "no-cache, no-store, must-revalidate" always;
        proxy_pass http://127.0.0.1:3005;      # no URI part: full /nginx-wl/api/... is passed
    }
    location /nginx-wl/ {
        proxy_hide_header Cache-Control;
        add_header Cache-Control "no-cache, no-store, must-revalidate" always;
        proxy_pass http://127.0.0.1:3005/;     # prefix stripped: UI and config.json served from "/"
    }
    ...
}
```

The frontend reads `config.json` relative to the page, so no `location = /config.json`
is needed at the server root, and it does not conflict with other apps on the same domain.
To override the prefix at the edge instead, add:

```nginx
location = /nginx-wl/config.json {
    default_type application/json;
    return 200 '{"prefix":"nginx-wl"}';
}
```

Put an nginx reverse proxy with TLS and `allow`/`deny` in front of `127.0.0.1:3005`.

## Notes

- Do not edit the whitelist file with editors that replace the file (e.g. vim)
  while the container is running: the single-file bind mount would keep pointing
  at the old inode until the container restarts.
- The whitelist lives in its own directory (`/etc/nginx/whitelist`), mounted as a whole,
  so the file can be edited on the host at any time and the app writes it atomically.
- Run `yarn install` once and commit `yarn.lock` for reproducible builds.
