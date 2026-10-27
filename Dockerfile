
FROM node:20-bullseye


RUN apt-get update && apt-get install -y python3 python3-pip


WORKDIR /app


COPY package*.json ./
COPY requirements.txt ./


RUN npm install


RUN pip3 install -r requirements.txt


COPY . .


CMD ["node", "index.js"]
