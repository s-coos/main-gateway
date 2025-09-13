# `main-gateway`

Lightweight HTTP relay that replicates every webhook request to multiple targets.

## Usage

You can run it directly:

```bash
npm i
npm run build
npm start
```

But it's recommended to use it with [server-manager](https://github.com/s-coos/server-manager) for non-stop deployment.  
It's designed to be used with server-manager.

```yaml
services:
  server-manager:
    image: server-manager # built locally
    ports:
      - 5172:8080
      - 127.0.0.1:5171:8081
      - 127.0.0.1:5170:9090
    volumes:
      - ./workdir:/workdir
    restart: unless-stopped
    extra_hosts:
      - "host.docker.internal:host-gateway"
```

## Configuration

Set environment variables to configure the gateway.

```ini
TARGET_HOST=host.docker.internal
TARGET_PORTS=5173,5174
PORT=4000 # or 4001
```

## License

MIT
