# Sistemas simulados (RRHH, SSD, Firmador) del ambiente QA. Version fija, como el frontend.
FROM nginx:1.31.8-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY . /usr/share/nginx/html
# Archivos del repo que no son parte del sitio.
RUN rm /usr/share/nginx/html/nginx.conf /usr/share/nginx/html/Dockerfile /usr/share/nginx/html/README.md

EXPOSE 80
