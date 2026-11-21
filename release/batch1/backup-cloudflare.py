"""Operator-only, read-only snapshot. Use a scoped READ token from the environment; never commit output."""
import argparse, getpass, hashlib, json, os, pathlib, re, subprocess, urllib.request


def main(out, use_curl=False):
    zone = os.environ.get('CF_ZONE_ID') or input('Cloudflare Zone ID for rangoutlet.com: ').strip()
    token = os.environ.get('CF_READ_TOKEN') or getpass.getpass('Zone-scoped read-only API token (hidden): ').strip()
    if not token or any(ord(c) < 33 or ord(c) > 126 for c in token):
        raise ValueError('Invalid token input')
    if not re.fullmatch('[0-9a-fA-F]{32}', zone):
        raise ValueError('Invalid zone ID')
    os.umask(0o077)
    out.mkdir(mode=0o700, exist_ok=False)
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args):
            return None
    opener = urllib.request.build_opener(NoRedirect())
    def read(endpoint):
        url = 'https://api.cloudflare.com/client/v4/zones/' + zone + endpoint
        if use_curl:
            # No token in argv, no curlrc, no redirects, normal certificate verification.
            result = subprocess.run(['curl', '-q', '--silent', '--show-error', '--fail', '--proto', '=https',
                                     '--no-location', '--max-time', '30', '--header', '@-', url],
                                    input=('Authorization: Bearer ' + token + '\n').encode(), stdout=subprocess.PIPE)
            if result.returncode: raise SystemExit('STOP: incomplete snapshot at ' + endpoint + '; check read permissions.')
            data = json.loads(result.stdout)
        else:
            req = urllib.request.Request(url, headers={'Authorization': 'Bearer ' + token})
            with opener.open(req, timeout=30) as response:
                data = json.load(response)
        if not data.get('success'):
            raise ValueError('Incomplete Cloudflare result: ' + endpoint)
        return data
    def write(name, obj):
        (out/name).write_text(json.dumps(obj, indent=2)+'\n')
    def paged(endpoint):
        result = []
        for n in range(1,10001):
            page = read(f'{endpoint}?per_page=50&page={n}')
            vals = page['result']; result.extend(vals)
            info = page.get('result_info', {})
            if ('total_pages' in info and n >= info['total_pages']) or not vals or (len(vals)<50 and not info.get('total_pages')):
                return result
        raise ValueError('Pagination incomplete')
    zoneinfo = read('')['result']
    if zoneinfo['name'] != 'rangoutlet.com':
        raise ValueError('Wrong zone')
    write('zone.json', zoneinfo)
    write('page-rules.json', paged('/pagerules'))
    write('single-redirect-entrypoint.json', read('/rulesets/phases/http_request_dynamic_redirect/entrypoint')['result'])
    write('dns.json', paged('/dns_records'))
    write('worker-routes.json', read('/workers/routes')['result'])
    (out/'SHA256SUMS').write_text(''.join(hashlib.sha256(f.read_bytes()).hexdigest()+'  '+f.name+'\n' for f in sorted(out.glob('*.json'))))
    print('GET-only snapshot captured; inspect completeness, compare order and trace both hosts before approval.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--curl', action='store_true', help='Use verified system curl for HTTPS GETs')
    parser.add_argument('output', help='NEW private directory outside Git')
    args = parser.parse_args()
    dest = pathlib.Path(args.output).resolve()
    if dest.is_relative_to(pathlib.Path(__file__).resolve().parents[2]): raise SystemExit('Backup must be outside this checkout')
    main(dest, args.curl)
