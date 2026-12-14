"""Review identity suggestions and explicitly approve eligible team members locally."""
import argparse
from .config import MODE
from .store import save, setup_indexes
from .company import team

def main():
    if MODE != 'azure': raise SystemExit('Identity review requires DATA_MODE=azure.')
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['list', 'approve', 'remove'])
    parser.add_argument('--azure-id')
    parser.add_argument('--employee-id')
    args = parser.parse_args()
    members = team()
    if args.action == 'list':
        for m in members:
            print(f"{m['name']} | Azure ID: {m['azure_id']} | Possible employee IDs: {', '.join(m['suggestions']) or 'none'} | verified: {m['verified']} | ambiguity: {m['ambiguous']}")
        return
    member = next((m for m in members if m['azure_id'] == args.azure_id), None)
    if not member: raise SystemExit('Azure identity is not a current team member.')
    setup_indexes()
    if args.action == 'remove':
        save('identity_mappings', args.azure_id, {'employee_id': '', 'eligible': False})
        print('Mapping disabled.')
        return
    if not args.employee_id or args.employee_id not in member['suggestions']:
        raise SystemExit('Employee ID must match the exact Azure/company email. Resolve non-matches through an approved administrative process.')
    if member['ambiguous']:
        raise SystemExit('Ambiguous name. Do not approve until a separate verified mapping process is available.')
    if any(m['azure_id'] != args.azure_id and m['employee_id'] == args.employee_id for m in members):
        raise SystemExit('Employee already linked to another current team member.')
    save('identity_mappings', args.azure_id, {'employee_id':args.employee_id, 'eligible':True})
    print('Verified mapping saved in ProjectPilot database.')

if __name__ == '__main__': main()
