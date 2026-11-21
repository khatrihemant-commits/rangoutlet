"""No-follow, read-only hosted preview test. Run from the candidate checkout. No SDK or token needed."""
import subprocess, tempfile
import argparse, base64, concurrent.futures, datetime, getpass, hashlib, http.client, json, os, pathlib, re, sys, threading, time, zipfile


def plan(root):
    batch = root/'migration-review/batch1'
    rows = lambda name: [json.loads(s) for s in (batch/name).read_text().splitlines()]
    with zipfile.ZipFile(root/'rangoutlet-batch1-kv-seed.zip') as z:
        raw = z.read('seed.json')
    if hashlib.sha256(raw).hexdigest() != 'f991f17c7dbc9204f1f2abbc05f5193de1175bfca98cd18e5f2c95f92fec1dc6':
        raise ValueError('Incorrect seed; use the pinned preview checkout')
    routes = {p: v for shard in json.loads(raw) for p,v in json.loads(shard['value']).items()}
    # (category, path, expected HTTP, expected raw Location, expected body digest)
    cases = []
    for row in rows('candidate-routes.jsonl'):
        p, to = row['sourcePath'], row['candidateDestination']
        assert routes[p] == ['perfume',to]
        cases.append(('perfume', p, 301, to, None))
    for p, (kind, target, *_) in routes.items():
        if kind in ('product','collection'):
            cases.append((kind,p,200,None,pathlib.PurePosixPath(target).stem))
        elif kind == 'nested':
            for q in ('','?variant=123&utm_source=review'):
                cases.append(('nested',p+q,301,target+q,None))
    for r in rows('excluded-missing.jsonl'):
        cases.append(('excluded',r['sourcePath'],404,None,None))
    _,p,_,to,_ = cases[0]
    cases.append(('tracking',p+'?utm_source=review',301,to,None))
    for held in [p+'?variant=123',p+'?utm_source=review&variant=123',p+'/', '/collections', '/collections/all','/products/unknown-batch1-preview']:
        cases.append(('held',held,404,None,None))
    cases.append(('checkout-disabled','/checkout',503,None,None))
    return cases


def curl_get(host, path, auth):
    # Reuse the operator's verified curl TLS stack. Credentials via stdin only;
    # ignore curlrc, prohibit redirect following and accept only HTTPS URLs.
    with tempfile.TemporaryFile() as bodyfile:
        with tempfile.NamedTemporaryFile() as headers:
            cmd = ['curl', '-q', '--silent', '--show-error', '--globoff', '--proto', '=https',
                   '--max-time', '25', '--no-location', '--suppress-connect-headers',
                   '--dump-header', headers.name]
            if auth:
                cmd.extend(['--header', '@-'])
            subprocess.run(cmd + ['https://' + host + path],
                                    input=(('Authorization: ' + auth + '\n').encode() if auth else b''),
                                    stdout=bodyfile, check=True)
            blocks = headers.read().rstrip(b'\r\n').split(b'\r\n\r\n')
            lines = blocks[-1].splitlines()
            code = int(lines[0].split()[1]); location = None
            for line in lines[1:]:
                k, _, v = line.partition(b':')
                if k.lower() == b'location': location = v.strip().decode('latin1')
            bodyfile.seek(0)
            return code, location, bodyfile.read()


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('--curl', action='store_true', help='Use system curl for verified HTTPS')
    args.add_argument('host');args.add_argument('--plan',action='store_true');a=args.parse_args()
    if not re.fullmatch(r'[0-9a-f]{8}-rangoutlet\.khatrihemant\.workers\.dev',a.host):
        args.error('Expected the exact version preview hostname, without https:// or a path')
    cases = plan(pathlib.Path.cwd());print(f'{len(cases)+2:,} preview GETs; no destination requests or writes.')
    if a.plan: return
    local=threading.local()
    def get(path, private=True):
        if not path.startswith('/') or path.startswith('//'): raise ValueError('Not a local request target')
        if a.curl: return curl_get(a.host,path,auth if private else None)
        if not hasattr(local,'conn'): local.conn=http.client.HTTPSConnection(a.host,timeout=25)
        # http.client does not follow redirects; the only connection authority is the pinned preview host.
        local.conn.request('GET',path,headers={'Authorization':auth} if private else {})
        r=local.conn.getresponse();return r.status,r.getheader('Location'),r.read()
    if get('/api/shop',False)[0]!=401:sys.exit('STOP: private gate did not return 401.')
    auth = 'Basic '+base64.b64encode(('review:'+getpass.getpass('Preview password (hidden): ')).encode()).decode()
    status,_,body=get('/api/shop');
    if status!=200 or json.loads(body).get('providers')!={'demo':False,'stripe':False,'paypal':False}:sys.exit(f'STOP: login or disabled-provider check failed (HTTP {status}).')
    def run(case):
        kind,p,code,to,sha=case; actual,loc,b=get(p);digest=hashlib.sha256(b).hexdigest() if sha else None
        return {'kind':kind,'path':p,'status':actual,'location':loc,'pass':actual==code and loc==to and sha==digest,'expectedStatus':code,'expectedLocation':to,'documentMatch':None if not sha else sha==digest}
    name='hosted-check-'+a.host.split('.')[0]+'-'+datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')+'.jsonl';failures=done=0
    os.umask(0o077)
    with open(name,'x') as report, concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for i in range(0,len(cases),8):
            for r in pool.map(run,cases[i:i+8]):
                report.write(json.dumps(r)+'\n');done+=1;failures+=not r['pass']
                if not r['pass'] and (r['status'] in (401,403,429) or r['status']>=500 or failures>=10):sys.exit(f'STOP: HTTP {r["status"]}; {done} checked, {failures} failures. Partial report: {name}')
            if done%200==0:print(f'{done}/{len(cases)} checked',flush=True)
            time.sleep(.1)
    print(f'Checked: {done} route checks + 2 access/provider checks. Failures: {failures}. Report: {name}')
    sys.exit(bool(failures))


if __name__=='__main__':main()
