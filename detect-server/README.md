# TypeR's text detection server

What answers "Online (TypeR)" in Detect Text: the same model as on the user's device
([typer-text-detect](https://huggingface.co/ImSakushi/typer-text-detect)), for computers without a
usable graphics card. The app shrinks the page to the 1280 px the model reads, sends that, and
draws the letters' outline itself from the answer. Pages are never written, nor logged.

Licence: AGPL-3.0, as the model.

## Limits

Each picture counts: a page, or one part of a long strip.

| who | limit |
| --- | --- |
| one install | 60 at once, then 20 a minute; 500 a day |
| one address | 1,500 a day |
| everyone | 20,000 a day; 2 done at once, 20 waiting |

Past one, the answer is a 429 with `Retry-After`. The app waits up to 10 s, else the page is done
on the user's device. Days start at midnight UTC, and a restart sets the counts back to zero.

## Try it here

```sh
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python test_server.py
.venv/bin/python server.py
```

Then, in TypeR Studio's console, before choosing "Online (TypeR)":

```js
localStorage.setItem("typer.web.textmask", JSON.stringify({ typerUrl: "http://127.0.0.1:8791" }))
```

## Put it on a server

Copy `server.py` and `requirements.txt` to `/opt/typer-detect`, make the `.venv` there, install
`typer-detect.service`, and have the web server pass the visitor's address. With Caddy:

```
detect.hayasaku.fr {
	# Port 80 is taken by something else on our machine
	tls {
		issuer acme {
			disable_http_challenge
		}
	}
	request_body {
		max_size 6MB
	}
	reverse_proxy 127.0.0.1:8791 {
		header_up X-Real-IP {remote_host}
	}
}
```

The DNS record points straight to the machine ("DNS only" at Cloudflare): the certificate and the
visitor's address both need it.
